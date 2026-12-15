const bcrypt = require("bcryptjs");
const { Staff, RevaluationRequest, Notice } = require("./models");

// Demo college accounts. These match the credentials shown on admin-login.html.
// Change the passwords with ADMIN_PASSWORD / STAFF_PASSWORD in .env if you deploy.
function demoAccounts() {
  if (process.env.NODE_ENV === "production" && (!process.env.ADMIN_PASSWORD || !process.env.STAFF_PASSWORD)) {
    throw new Error("Set ADMIN_PASSWORD and STAFF_PASSWORD in .env before the first production start.");
  }
  const adminPassword = process.env.ADMIN_PASSWORD || "AdminDemo123!";
  const staffPassword = process.env.STAFF_PASSWORD || "StaffDemo123!";
  return [
    { staffCode: "admin-01", fullName: "Demo Administrator", email: "admin@ers.demo", role: "admin", password: adminPassword },
    { staffCode: "staff-01", fullName: "Ananya Sharma", email: "ananya.staff@ers.demo", role: "staff", password: staffPassword },
    { staffCode: "staff-02", fullName: "Rohan Mehta", email: "rohan.staff@ers.demo", role: "staff", password: staffPassword },
    { staffCode: "staff-03", fullName: "Priya Nair", email: "priya.staff@ers.demo", role: "staff", password: staffPassword }
  ];
}

const staffNames = { "staff-01": "Ananya Sharma", "staff-02": "Rohan Mehta", "staff-03": "Priya Nair" };

function makeSampleRequest(suffix, studentName, course, semester, subject, status, assignedStaffId, hoursAgo) {
  const reference = `DEMO-APP-SAMPLE-${suffix}`;
  const createdAt = new Date(Date.now() - hoursAgo * 60 * 60 * 1000);
  const assignedAt = assignedStaffId ? new Date(createdAt.getTime() + 15 * 60 * 1000) : null;
  const request = {
    application: {
      applicationReference: reference,
      submittedAt: createdAt.toLocaleString("en-IN"),
      studentName,
      rollNumber: `SAMPLE-${suffix}`,
      email: `${suffix}@example.test`,
      phone: "0000000000",
      course,
      semester: `Semester ${semester}`,
      examSession: "April 2026",
      subject,
      paperCode: `DEMO-${suffix}`,
      paperCount: 1,
      reason: "Fictional sample request for testing the review workflow.",
      documents: ["sample-marksheet.pdf", "sample-id.pdf", "sample-hall-ticket.pdf"],
      amount: 350,
      paymentMode: "UPI"
    },
    transaction: {
      transactionId: `DEMO-TXN-SAMPLE-${suffix}`,
      transactionTime: createdAt.toLocaleString("en-IN")
    },
    payment: { provider: "demo", status: "paid", paidAt: createdAt },
    examiners: assignedStaffId ? [{ staffId: assignedStaffId, role: "first", assignedAt }] : [],
    status,
    remarks: "",
    assignedStaffId,
    createdAt,
    assignedAt,
    dueAt: assignedAt ? new Date(assignedAt.getTime() + 48 * 60 * 60 * 1000) : null,
    result: null,
    isSample: true
  };
  if (status === "in_review") request.remarks = "Approved and assigned for revaluation.";
  if (status === "rejected") request.remarks = "Fictional sample: a required supporting document needs correction.";
  if (status === "completed") {
    request.remarks = "Fictional sample review completed.";
    request.result = {
      previousMarks: 61,
      revisedMarks: 68,
      staffRemark: "Fictional sample marks entry for dashboard testing.",
      recordedAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
      recordedBy: staffNames[assignedStaffId],
      staffId: assignedStaffId
    };
  }
  return request;
}

const sampleSpecs = [
  ["101", "Sample Student A", "B.Com", 4, "Financial Accounting", "pending_review", null, 4],
  ["202", "Sample Student B", "B.Com", 6, "Business Statistics", "in_review", "staff-01", 18],
  ["303", "Sample Student C", "B.Com", 2, "Cost Accounting", "pending_review", null, 1],
  ["404", "Sample Student D", "B.Sc. IT", 1, "Programming Fundamentals", "pending_review", null, 2],
  ["405", "Sample Student E", "BCA", 3, "Data Structures", "pending_review", null, 3],
  ["406", "Sample Student F", "BA", 5, "English Literature", "in_review", "staff-02", 12],
  ["407", "Sample Student G", "BBA", 2, "Principles of Management", "pending_review", null, 5],
  ["408", "Sample Student H", "B.Sc. CS", 6, "Database Systems", "in_review", "staff-03", 16],
  ["409", "Sample Student I", "B.Tech", 4, "Engineering Mathematics", "pending_review", null, 7],
  ["410", "Sample Student J", "MBA", 2, "Marketing Management", "in_review", "staff-01", 20],
  ["411", "Sample Student K", "M.Com", 3, "Corporate Accounting", "pending_review", null, 9],
  ["412", "Sample Student L", "MCA", 1, "Computer Networks", "completed", "staff-02", 30],
  ["413", "Sample Student M", "B.Sc. IT", 5, "Web Technology", "in_review", "staff-02", 26],
  ["414", "Sample Student N", "BA", 1, "Economics", "pending_review", null, 11],
  ["415", "Sample Student O", "BBA", 6, "Human Resource Management", "in_review", "staff-03", 32],
  ["416", "Sample Student P", "B.Tech", 7, "Operating Systems", "rejected", null, 14],
  ["417", "Sample Student Q", "M.Sc.", 2, "Statistical Learning", "pending_review", null, 15],
  ["418", "Sample Student R", "M.Com", 4, "Business Research Methods", "in_review", "staff-01", 38]
];

const sampleNotices = [
  ["B.Sc. IT", "Sem 4", "15 Aug", "22 Aug"], ["B.Com", "Sem 6", "18 Aug", "25 Aug"], ["BA", "Sem 2", "20 Aug", "27 Aug"],
  ["B.Sc. CS", "Sem 5", "22 Aug", "29 Aug"], ["MBA", "Sem 1", "25 Aug", "01 Sep"], ["M.Com", "Sem 3", "27 Aug", "03 Sep"],
  ["B.Tech", "Sem 2", "01 Sep", "08 Sep"], ["BCA", "Sem 6", "03 Sep", "10 Sep"], ["MCA", "Sem 4", "05 Sep", "12 Sep"],
  ["BBA", "Sem 5", "08 Sep", "15 Sep"], ["M.Sc.", "Sem 1", "10 Sep", "17 Sep"], ["Ph.D.", "Sem 3", "12 Sep", "19 Sep"],
  ["B.Sc. IT", "Sem 5", "14 Nov", "21 Nov"], ["B.Com", "Sem 4", "16 Nov", "23 Nov"], ["BA", "Sem 6", "18 Nov", "25 Nov"],
  ["B.Sc. CS", "Sem 2", "20 Nov", "27 Nov"], ["MBA", "Sem 3", "22 Nov", "29 Nov"]
];

// Creates the admin/staff accounts and the fictional sample requests the
// first time the server starts on an empty database. Existing data is never changed.
async function seedDatabase(logger = console) {
  for (const account of demoAccounts()) {
    // Skip the account if it already exists, even if its email was changed later in the database.
    const exists = await Staff.exists({ $or: [{ staffCode: account.staffCode }, { email: account.email }] });
    if (exists) continue;
    const { password, ...details } = account;
    await Staff.create({ ...details, passwordHash: await bcrypt.hash(password, 12) });
    logger.log(`Created ${account.role} account: ${account.email}`);
  }

  if (await Notice.countDocuments() === 0) {
    await Notice.insertMany(sampleNotices.map(([course, semester, start, end]) => ({
      course,
      semester,
      examSession: "April 2026",
      startDate: new Date(`${start} 2026 00:00:00 GMT+0530`),
      lastDate: new Date(`${end} 2026 23:59:59 GMT+0530`),
      details: "Students may apply for revaluation of the answer paper within the dates shown. Keep your hall ticket and marksheet ready as PDF files."
    })));
    logger.log(`Added ${sampleNotices.length} revaluation notices.`);
  }

  if (process.env.SEED_SAMPLE_REQUESTS === "false") return;
  const sampleCount = await RevaluationRequest.countDocuments({ isSample: true });
  if (sampleCount === 0) {
    await RevaluationRequest.insertMany(sampleSpecs.map((spec) => makeSampleRequest(...spec)));
    logger.log(`Added ${sampleSpecs.length} fictional sample revaluation requests.`);
  }
}

module.exports = { seedDatabase };
