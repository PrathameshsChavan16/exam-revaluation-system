// Integration tests: run the real Express app against a separate MongoDB test database.
// Requires MongoDB running locally (or TEST_MONGODB_URI). Skipped automatically otherwise.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "integration-test-secret-that-is-at-least-32-bytes";
process.env.MONGODB_URI = process.env.TEST_MONGODB_URI || "mongodb://127.0.0.1:27017/exam_revaluation_test";
process.env.SMTP_HOST = ""; // tests never send real emails, even if .env has SMTP settings
process.env.RAZORPAY_KEY_ID = "";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");

let base;
let server;
let skip = false;
const pdf = Buffer.from("%PDF-1.4\n% test document\n");

function client() {
  let cookies = {};
  return async function call(method, path, body, isForm = false) {
    const headers = { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ") };
    if (body && !isForm) headers["Content-Type"] = "application/json";
    const response = await fetch(base + path, { method, headers, body: body ? (isForm ? body : JSON.stringify(body)) : undefined, redirect: "manual" });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const [name, value] = pair.split("=");
      if (value) cookies[name] = value; else delete cookies[name];
    }
    const text = await response.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (error) { json = text; }
    return { status: response.status, body: json, headers: response.headers };
  };
}

function applicationForm(rollNumber, overrides = {}) {
  const form = new FormData();
  form.append("application", JSON.stringify({
    studentName: "Test Student", rollNumber, email: "x@example.com", phone: "9876543210",
    course: "B.Sc. CS", semester: "Semester 5", examSession: "November 2026",
    subject: "Database Management Systems", paperCode: "USCS501", paperCount: 1,
    reason: "Marks lower than expected", paymentMode: "UPI", ...overrides
  }));
  for (const name of ["studentIdDocument", "marksheet", "admitCard"]) {
    form.append(name, new Blob([pdf], { type: "application/pdf" }), `${name}.pdf`);
  }
  return form;
}

test.before(async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000 });
  } catch (error) {
    skip = true;
    return;
  }
  await mongoose.connection.db.dropDatabase();
  const { app } = require("../server");
  const { seedDatabase } = require("../server/seed");
  const models = require("../server/models");
  await Promise.all(Object.values(models).filter((model) => typeof model.init === "function").map((model) => model.init()));
  await seedDatabase({ log() {} });
  await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) server.close();
  if (!skip) {
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
});

test("full revaluation workflow with moderation, documents and results verification", async (t) => {
  if (skip) return t.skip("MongoDB is not running");
  const student = client();
  const admin = client();
  const staffA = client();
  const staffB = client();
  const outsider = client();

  // student registers (semester 7 is now allowed)
  let r = await student("POST", "/api/auth/register", {
    fullName: "Riya Patil", studentId: "CS2026001", email: "riya@example.com",
    mobile: "9123456780", course: "B.Tech", semester: "7", password: "Secret12345"
  });
  assert.equal(r.status, 201);

  // admin imports official results for November 2026
  r = await admin("POST", "/api/staff/login", { email: "admin@ers.demo", password: "AdminDemo123!", role: "admin" });
  assert.equal(r.status, 200);
  assert.equal(r.body.session.passwordChanged, false);
  r = await admin("POST", "/api/admin/results", { rows: [
    { rollNumber: "CS2026001", examSession: "November 2026", subject: "Database Management Systems", paperCode: "USCS501", marks: 38 },
    { rollNumber: "BAD", examSession: "", subject: "x", paperCode: "y", marks: 5 }
  ] });
  assert.equal(r.body.imported, 1);
  assert.equal(r.body.rejected, 1);

  // a paper that is not in the official results is refused
  r = await student("POST", "/api/requests", applicationForm("CS2026001", { paperCode: "USCS999" }), true);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /No official result/);

  // roll number must match the account
  r = await student("POST", "/api/requests", applicationForm("SOMEONE-ELSE"), true);
  assert.equal(r.status, 400);

  // a non-PDF upload is refused
  const bad = applicationForm("CS2026001");
  bad.set("marksheet", new Blob(["not a pdf"]), "marksheet.pdf");
  r = await student("POST", "/api/requests", bad, true);
  assert.equal(r.status, 400);

  // valid application: saved as payment pending with official marks and uploaded files
  r = await student("POST", "/api/requests", applicationForm("CS2026001"), true);
  assert.equal(r.status, 201);
  const ref = r.body.request.application.applicationReference;
  assert.equal(r.body.request.status, "payment_pending");
  assert.equal(r.body.request.officialMarks, 38);
  assert.equal(r.body.request.files.length, 3);
  const fileId = r.body.request.files[0].fileId;

  // duplicate application for the same paper is refused
  r = await student("POST", "/api/requests", applicationForm("CS2026001"), true);
  assert.equal(r.status, 409);

  // unpaid requests are hidden from the admin
  r = await admin("GET", "/api/requests");
  assert.ok(!r.body.requests.some((item) => item.application.applicationReference === ref));

  // wrong test code, then payment
  r = await student("POST", `/api/payments/${ref}/demo`, { code: "000000" });
  assert.equal(r.status, 400);
  r = await student("POST", `/api/payments/${ref}/demo`, { code: "123456" });
  assert.equal(r.status, 200);
  assert.equal(r.body.request.status, "pending_review");
  assert.equal(r.body.request.payment.status, "paid");

  // documents: owner and admin can open, an outsider cannot
  r = await student("GET", `/api/documents/${fileId}`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "application/pdf");
  r = await admin("GET", `/api/documents/${fileId}`);
  assert.equal(r.status, 200);
  r = await outsider("GET", `/api/documents/${fileId}`);
  assert.equal(r.status, 403);

  // admin adds a new staff member and assigns the first examiner
  r = await admin("POST", "/api/admin/staff", { fullName: "Kiran Joshi", email: "kiran.staff@ers.demo", password: "Temporary123" });
  assert.equal(r.status, 201);
  assert.equal(r.body.staff.id, "staff-04");
  r = await admin("POST", `/api/requests/${ref}/approve`, { staffId: "staff-01" });
  assert.equal(r.body.request.status, "in_review");

  // staff-02 cannot see or mark it; staff-01 cannot open documents of other requests
  await staffA("POST", "/api/staff/login", { email: "ananya.staff@ers.demo", password: "StaffDemo123!", role: "staff" });
  await staffB("POST", "/api/staff/login", { email: "rohan.staff@ers.demo", password: "StaffDemo123!", role: "staff" });
  r = await staffB("GET", "/api/requests");
  assert.ok(!r.body.requests.some((item) => item.application.applicationReference === ref));
  r = await staffB("GET", `/api/documents/${fileId}`);
  assert.equal(r.status, 403);
  r = await staffA("GET", `/api/documents/${fileId}`);
  assert.equal(r.status, 200);

  // first examiner: big change (38 → 52) → moderation; previous marks forced to official 38
  r = await staffA("POST", `/api/requests/${ref}/result`, { previousMarks: 99, revisedMarks: 52, staffRemark: "Q4 and Q5 re-totalled" });
  assert.equal(r.status, 200);
  assert.equal(r.body.moderation, true);
  assert.equal(r.body.request.status, "awaiting_moderation");
  assert.equal(r.body.request.firstResult.previousMarks, 38);

  // moderator must be a different examiner
  r = await admin("POST", `/api/requests/${ref}/approve`, { staffId: "staff-01" });
  assert.equal(r.status, 400);
  r = await admin("POST", `/api/requests/${ref}/approve`, { staffId: "staff-02" });
  assert.equal(r.body.request.stage, "moderation");

  // reassign to Kiran, then Kiran completes moderation
  r = await admin("POST", `/api/requests/${ref}/reassign`, { staffId: "staff-04" });
  assert.equal(r.body.request.assignedStaffId, "staff-04");
  const kiran = client();
  await kiran("POST", "/api/staff/login", { email: "kiran.staff@ers.demo", password: "Temporary123", role: "staff" });
  r = await kiran("POST", `/api/requests/${ref}/result`, { previousMarks: 38, revisedMarks: 49, staffRemark: "Moderated: Q5 partly correct" });
  assert.equal(r.body.request.status, "completed");
  assert.equal(r.body.request.result.revisedMarks, 49);

  // student sees the final result
  r = await student("GET", "/api/requests/mine");
  const mine = r.body.requests.find((item) => item.application.applicationReference === ref);
  assert.equal(mine.status, "completed");
  assert.equal(mine.result.revisedMarks, 49);

  // deactivated staff cannot sign in
  r = await admin("PATCH", "/api/admin/staff/staff-04", { active: false });
  assert.equal(r.status, 200);
  r = await client()("POST", "/api/staff/login", { email: "kiran.staff@ers.demo", password: "Temporary123", role: "staff" });
  assert.equal(r.status, 403);
});

test("withdraw, reject with refund, notices, password reset and change", async (t) => {
  if (skip) return t.skip("MongoDB is not running");
  const mailer = require("../server/mailer");
  const student = client();
  const admin = client();
  await student("POST", "/api/auth/register", {
    fullName: "Arjun Desai", studentId: "CS2026002", email: "arjun@example.com",
    mobile: "9123456781", course: "B.Sc. CS", semester: "5", password: "Secret12345"
  });
  await admin("POST", "/api/staff/login", { email: "admin@ers.demo", password: "AdminDemo123!", role: "admin" });

  // withdraw after payment → refund pending
  let r = await student("POST", "/api/requests", applicationForm("CS2026002", { examSession: "April 2027", paperCode: "USCS601" }), true);
  const ref = r.body.request.application.applicationReference;
  await student("POST", `/api/payments/${ref}/demo`, { code: "123456" });
  r = await student("POST", `/api/requests/${ref}/withdraw`);
  assert.equal(r.body.request.status, "withdrawn");
  assert.equal(r.body.request.payment.status, "refund_pending");

  // reject → refund pending
  r = await student("POST", "/api/requests", applicationForm("CS2026002", { examSession: "April 2027", paperCode: "USCS602" }), true);
  const ref2 = r.body.request.application.applicationReference;
  await student("POST", `/api/payments/${ref2}/demo`, { code: "123456" });
  r = await admin("POST", `/api/requests/${ref2}/reject`, { remarks: "Hall ticket unreadable" });
  assert.equal(r.body.request.payment.status, "refund_pending");
  r = await student("POST", `/api/requests/${ref2}/withdraw`);
  assert.equal(r.status, 409);

  // notices CRUD
  r = await admin("POST", "/api/admin/notices", { course: "B.Sc. CS", semester: "Sem 5", startDate: "2026-11-01", lastDate: "2026-11-30", examSession: "November 2026" });
  assert.equal(r.status, 201);
  const noticeId = r.body.notice.id;
  r = await client()("GET", "/api/notices");
  assert.ok(r.body.notices.some((notice) => notice.id === noticeId));
  r = await student("POST", "/api/admin/notices", { course: "x", semester: "y", startDate: "2026-01-01", lastDate: "2026-01-02" });
  assert.equal(r.status, 401);
  r = await admin("DELETE", `/api/admin/notices/${noticeId}`);
  assert.equal(r.status, 204);

  // forgot / reset password using the emailed link
  r = await client()("POST", "/api/auth/forgot-password", { email: "arjun@example.com" });
  assert.equal(r.status, 200);
  const mail = mailer.outbox.filter((message) => message.to === "arjun@example.com" && /Reset/.test(message.subject)).pop();
  const token = mail.text.match(/token=([a-f0-9]{64})/)[1];
  r = await client()("POST", "/api/auth/reset-password", { token, password: "BrandNew12345" });
  assert.equal(r.status, 200);
  r = await client()("POST", "/api/auth/reset-password", { token, password: "Another12345" });
  assert.equal(r.status, 400, "a reset link works only once");
  r = await client()("POST", "/api/auth/login", { email: "arjun@example.com", password: "BrandNew12345" });
  assert.equal(r.status, 200);

  // email verification link
  const verify = mailer.outbox.filter((message) => message.to === "riya@example.com" && /Verify/.test(message.subject)).pop();
  const vtoken = verify.text.match(/token=([a-f0-9]{64})/)[1];
  r = await client()("GET", `/api/auth/verify-email?token=${vtoken}`);
  assert.equal(r.status, 302);
  assert.match(r.headers.get("location"), /verified=1/);

  // email verification with the 6-digit code
  const meera = client();
  r = await meera("POST", "/api/auth/register", { fullName: "Meera Joshi", studentId: "CODE-01", email: "meera@example.com", mobile: "9876543211", course: "BSc Computer Science", semester: "5", password: "MeeraPass123" });
  assert.equal(r.status, 201);
  const codeMail = mailer.outbox.filter((message) => message.to === "meera@example.com" && /Verify/.test(message.subject)).pop();
  const code = codeMail.text.match(/code is: (\d{6})/)[1];
  r = await meera("POST", "/api/auth/verify-code", { code: code === "000000" ? "111111" : "000000" });
  assert.equal(r.status, 400, "a wrong code is refused");
  r = await meera("POST", "/api/auth/verify-code", { code });
  assert.equal(r.status, 200);
  assert.equal(r.body.student.emailVerified, true);
  r = await client()("POST", "/api/auth/verify-code", { code });
  assert.equal(r.status, 401, "the code needs the student to be signed in");

  // profile photo: real image accepted, renamed PDF refused, photo can be removed
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6300010000000500010d0a2db40000000049454e44ae426082", "hex");
  let photoForm = new FormData();
  photoForm.append("photo", new Blob([pdf], { type: "image/png" }), "fake.png");
  r = await meera("POST", "/api/auth/photo", photoForm, true);
  assert.equal(r.status, 400, "a PDF renamed to .png is refused");
  photoForm = new FormData();
  photoForm.append("photo", new Blob([png], { type: "image/png" }), "me.png");
  r = await meera("POST", "/api/auth/photo", photoForm, true);
  assert.equal(r.status, 200);
  assert.match(r.body.student.photoUrl, /^\/api\/auth\/photo\?v=\d+$/);
  r = await meera("GET", "/api/auth/photo");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/png");
  r = await client()("GET", "/api/auth/photo");
  assert.equal(r.status, 401, "only the signed-in student can see the photo");
  r = await meera("DELETE", "/api/auth/photo");
  assert.equal(r.status, 200);
  assert.equal(r.body.student.photoUrl, null);

  // feedback: checked, saved, linked to the signed-in student, managed by the admin
  r = await client()("POST", "/api/feedback", { rating: 6, category: "Payment", message: "Payment page works well." });
  assert.equal(r.status, 400, "rating must be 1 to 5");
  r = await client()("POST", "/api/feedback", { rating: 4, category: "Payment", message: "short" });
  assert.equal(r.status, 400, "message must be at least 10 characters");
  r = await client()("POST", "/api/feedback", { rating: 5, category: "Suggestion", message: "spam spam spam spam", website: "http://spam" });
  assert.equal(r.status, 201, "bots get a normal answer");
  r = await meera("POST", "/api/feedback", { rating: 4, category: "Payment", message: "Payment was easy, receipt button was hard to find." });
  assert.equal(r.status, 201);
  r = await client()("GET", "/api/admin/feedback");
  assert.equal(r.status, 401, "only the admin can read feedback");
  r = await admin("GET", "/api/admin/feedback");
  assert.equal(r.status, 200);
  assert.equal(r.body.feedback.length, 1, "the bot message was not saved");
  const fb = r.body.feedback[0];
  assert.equal(fb.name, "Meera Joshi");
  assert.equal(fb.fromStudent, true);
  assert.equal(r.body.summary.unread, 1);
  r = await admin("PATCH", `/api/admin/feedback/${fb.id}`, { reviewed: true });
  assert.equal(r.status, 200);
  r = await admin("GET", "/api/admin/feedback");
  assert.equal(r.body.summary.unread, 0);
  r = await admin("DELETE", `/api/admin/feedback/${fb.id}`);
  assert.equal(r.status, 204);

  // admin changes the default password
  r = await admin("POST", "/api/staff/change-password", { currentPassword: "wrong", newPassword: "NewAdmin12345" });
  assert.equal(r.status, 400);
  r = await admin("POST", "/api/staff/change-password", { currentPassword: "AdminDemo123!", newPassword: "NewAdmin12345" });
  assert.equal(r.status, 200);
  r = await admin("GET", "/api/staff/me");
  assert.equal(r.body.session.passwordChanged, true);
});

test("overdue reviews trigger one reminder email", async (t) => {
  if (skip) return t.skip("MongoDB is not running");
  const { RevaluationRequest } = require("../server/models");
  const { sendOverdueReminders } = require("../server");
  const mailer = require("../server/mailer");
  await RevaluationRequest.updateOne({ "application.applicationReference": "DEMO-APP-SAMPLE-202" }, { $set: { dueAt: new Date(Date.now() - 3600 * 1000) } });
  const before = mailer.outbox.length;
  await sendOverdueReminders();
  await sendOverdueReminders();
  const reminders = mailer.outbox.slice(before).filter((message) => /Overdue/.test(message.subject));
  assert.equal(reminders.length, 1);
});

test("Razorpay signature check", () => {
  const { isValidRazorpaySignature } = require("../server/payments");
  const secret = "test_secret";
  const good = crypto.createHmac("sha256", secret).update("order_1|pay_1").digest("hex");
  assert.equal(isValidRazorpaySignature("order_1", "pay_1", good, secret), true);
  assert.equal(isValidRazorpaySignature("order_1", "pay_2", good, secret), false);
  assert.equal(isValidRazorpaySignature("order_1", "pay_1", "abc", secret), false);
});
