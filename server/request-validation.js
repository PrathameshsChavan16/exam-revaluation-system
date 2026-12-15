const PAYMENT_MODES = new Set([
  "UPI",
  "Debit / credit card",
  "Net banking",
  "Mobile wallet"
]);

const DOCUMENT_TYPES = ["studentIdDocument", "marksheet", "admitCard", "feeReceipt"];
const REQUIRED_DOCUMENTS = ["studentIdDocument", "marksheet", "admitCard"];

function isText(value, min, max) {
  return typeof value === "string" && value.trim().length >= min && value.trim().length <= max;
}

// Validates the application form sent by the student. Returns an error message or null.
function validateApplication(application, feePerPaper = 350) {
  if (!application || typeof application !== "object" || Array.isArray(application)) {
    return "Application details are missing.";
  }
  const a = application;

  if (!isText(a.studentName, 2, 100)) return "Enter the student name (2 to 100 characters).";
  if (!isText(a.rollNumber, 1, 40)) return "Enter a valid student ID / roll number.";
  if (typeof a.email !== "string" || a.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email.trim())) {
    return "Enter a valid email address.";
  }
  if (typeof a.phone !== "string" || !/^\d{10}$/.test(a.phone.trim())) return "Enter a valid 10-digit mobile number.";
  if (!isText(a.course, 1, 100)) return "Select a course.";
  if (typeof a.semester !== "string" || !/^Semester [1-8]$/.test(a.semester)) return "Select a semester.";
  if (!isText(a.examSession, 1, 50)) return "Enter the examination session.";
  if (!isText(a.subject, 1, 100)) return "Enter the subject.";
  if (a.paperCode !== undefined && (typeof a.paperCode !== "string" || a.paperCode.length > 40)) {
    return "The paper code is too long.";
  }
  if (!Number.isInteger(a.paperCount) || a.paperCount < 1 || a.paperCount > 5) return "Choose 1 to 5 papers.";
  if (!isText(a.reason, 1, 1000)) return "Enter the reason for revaluation (up to 1000 characters).";
  if (!PAYMENT_MODES.has(a.paymentMode)) return "Select a valid payment mode.";
  if (a.amount !== undefined && a.amount !== a.paperCount * feePerPaper) {
    return "The fee amount does not match the number of papers.";
  }

  return null;
}

// Checks the uploaded files (multer memory files grouped by field name).
function validateUploadedFiles(filesByField) {
  const files = filesByField || {};
  for (const type of REQUIRED_DOCUMENTS) {
    if (!files[type] || !files[type][0]) return "Attach the student ID card, marksheet and hall ticket as PDF files.";
  }
  for (const type of Object.keys(files)) {
    if (!DOCUMENT_TYPES.includes(type)) return "An unexpected file was uploaded.";
    const file = files[type][0];
    if (!/\.pdf$/i.test(file.originalname)) return `${file.originalname} is not a PDF file.`;
    if (!file.buffer || file.buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
      return `${file.originalname} is not a valid PDF file.`;
    }
  }
  return null;
}

// Validates marks entered by exam staff.
function validateResult(body) {
  if (!body || typeof body !== "object") return "Enter the marks and a work note.";
  const previous = Number(body.previousMarks);
  const revised = Number(body.revisedMarks);
  const remark = typeof body.staffRemark === "string" ? body.staffRemark.trim() : "";
  if (!Number.isFinite(previous) || !Number.isFinite(revised) ||
      previous < 0 || previous > 100 || revised < 0 || revised > 100) {
    return "Enter marks from 0 to 100.";
  }
  if (remark.length < 5 || remark.length > 500) return "Enter a work note of 5 to 500 characters.";
  return null;
}

function validatePassword(password) {
  if (typeof password !== "string" || password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    return "The password must be at least 8 characters and no more than 72 bytes.";
  }
  return null;
}

// One row of the official results import.
function validateResultRow(row) {
  if (!row || typeof row !== "object") return "Invalid row.";
  if (!isText(row.rollNumber, 1, 40)) return "Roll number is missing.";
  if (!isText(row.examSession, 1, 50)) return "Exam session is missing.";
  if (!isText(row.subject, 1, 100)) return "Subject is missing.";
  if (!isText(row.paperCode, 1, 40)) return "Paper code is missing.";
  const marks = Number(row.marks);
  if (!Number.isFinite(marks) || marks < 0 || marks > 100) return "Marks must be 0 to 100.";
  return null;
}

module.exports = {
  validateApplication,
  validateUploadedFiles,
  validateResult,
  validatePassword,
  validateResultRow,
  PAYMENT_MODES,
  DOCUMENT_TYPES
};
