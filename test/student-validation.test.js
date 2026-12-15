const test = require("node:test");
const assert = require("node:assert/strict");
const { validateStudentDetails } = require("../server/student-validation");

const validStudent = {
  fullName: "Student Example",
  studentId: "STU-1001",
  email: "student@example.edu",
  mobile: "1234567890",
  course: "BSc Computer Science",
  semester: "3",
  password: "student-password"
};

test("accepts valid student registration details", () => {
  assert.equal(validateStudentDetails(validStudent), null);
});

test("rejects missing and malformed registration details", () => {
  assert.match(validateStudentDetails(null), /valid student details/);
  assert.match(validateStudentDetails({ ...validStudent, email: "not-an-email" }), /valid email/);
  assert.match(validateStudentDetails({ ...validStudent, mobile: "12345" }), /10-digit/);
  assert.equal(validateStudentDetails({ ...validStudent, semester: "8" }), null);
  assert.match(validateStudentDetails({ ...validStudent, semester: "9" }), /semester/);
});

test("rejects passwords outside the bcrypt-safe limits", () => {
  assert.match(validateStudentDetails({ ...validStudent, password: "short" }), /8 characters/);
  assert.match(validateStudentDetails({ ...validStudent, password: "é".repeat(37) }), /72 bytes/);
});
