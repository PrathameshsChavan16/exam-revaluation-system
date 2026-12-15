const test = require("node:test");
const assert = require("node:assert/strict");
const { validateApplication, validateResult } = require("../server/request-validation");

const validApplication = {
  applicationReference: "DEMO-APP-TEST-12345",
  submittedAt: "29 Oct 2026, 2:40 pm",
  studentName: "Student Example",
  rollNumber: "STU-1001",
  email: "student@example.edu",
  phone: "9876543210",
  course: "B.Sc. CS",
  semester: "Semester 5",
  examSession: "April 2026",
  subject: "Database Systems",
  paperCode: "USCS501",
  paperCount: 2,
  reason: "Marks lower than expected.",
  paymentMode: "UPI",
  amount: 700
};

test("accepts a valid revaluation application", () => {
  assert.equal(validateApplication(validApplication), null);
});

test("rejects a fee that does not match the number of papers", () => {
  assert.match(validateApplication({ ...validApplication, amount: 350 }), /fee amount/);
});

test("rejects bad payment modes, paper counts and uploads", () => {
  const { validateUploadedFiles } = require("../server/request-validation");
  const pdf = (name) => [{ originalname: name, buffer: Buffer.from("%PDF-1.4") }];
  assert.equal(validateUploadedFiles({ studentIdDocument: pdf("a.pdf"), marksheet: pdf("b.pdf"), admitCard: pdf("c.pdf") }), null);
  assert.match(validateUploadedFiles({ studentIdDocument: pdf("a.pdf") }), /Attach/);
  assert.match(validateUploadedFiles({ studentIdDocument: pdf("a.pdf"), marksheet: [{ originalname: "b.pdf", buffer: Buffer.from("hello") }], admitCard: pdf("c.pdf") }), /not a valid PDF/);
  assert.match(validateApplication({ ...validApplication, paymentMode: "Cash" }), /payment mode/);
  assert.match(validateApplication({ ...validApplication, paperCount: 6, amount: 2100 }), /1 to 5/);
  assert.match(validateApplication(null), /missing/);
});

test("validates staff marks entry", () => {
  assert.equal(validateResult({ previousMarks: 40, revisedMarks: 48, staffRemark: "Q4 re-totalled" }), null);
  assert.match(validateResult({ previousMarks: 40, revisedMarks: 101, staffRemark: "Q4 re-totalled" }), /0 to 100/);
  assert.match(validateResult({ previousMarks: 40, revisedMarks: 48, staffRemark: "ok" }), /work note/);
});
