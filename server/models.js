const mongoose = require("mongoose");

// ---------------------------------------------------------------
// students — student accounts
// ---------------------------------------------------------------
const studentSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    studentId: { type: String, required: true, trim: true, maxlength: 40 },
    studentIdNormalized: { type: String, required: true, lowercase: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    mobile: { type: String, required: true, trim: true, match: /^\d{10}$/ },
    course: { type: String, required: true, trim: true, maxlength: 100 },
    semester: { type: Number, required: true, min: 1, max: 8 },
    passwordHash: { type: String, required: true, select: false },
    emailVerified: { type: Boolean, default: false },
    verifyTokenHash: { type: String, default: null, select: false },
    verifyCodeHash: { type: String, default: null, select: false },
    verifyCodeExpires: { type: Date, default: null, select: false },
    verifyCodeAttempts: { type: Number, default: 0, select: false },
    // profile photo (JPG / PNG / WEBP, max 2 MB) stored inside the student record
    photoData: { type: Buffer, default: null, select: false },
    photoType: { type: String, default: null, select: false },
    photoUpdatedAt: { type: Date, default: null },
    resetTokenHash: { type: String, default: null, select: false },
    resetTokenExpires: { type: Date, default: null, select: false }
  },
  { timestamps: true }
);

studentSchema.index({ email: 1 }, { unique: true });
studentSchema.index({ studentIdNormalized: 1 }, { unique: true });

// ---------------------------------------------------------------
// staffs — administrator and exam staff accounts
// ---------------------------------------------------------------
const staffSchema = new mongoose.Schema(
  {
    staffCode: { type: String, required: true, trim: true, maxlength: 40 },
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    role: { type: String, required: true, enum: ["admin", "staff"] },
    active: { type: Boolean, default: true },
    passwordHash: { type: String, required: true, select: false },
    passwordChangedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

staffSchema.index({ email: 1 }, { unique: true });
staffSchema.index({ staffCode: 1 }, { unique: true });

// ---------------------------------------------------------------
// revaluationrequests — one document per application
// ---------------------------------------------------------------
const applicationSchema = new mongoose.Schema(
  {
    applicationReference: { type: String, required: true, trim: true, maxlength: 60 },
    submittedAt: { type: String, required: true, maxlength: 60 },
    studentName: { type: String, required: true, trim: true, maxlength: 100 },
    rollNumber: { type: String, required: true, trim: true, maxlength: 40 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    phone: { type: String, required: true, trim: true, maxlength: 10 },
    course: { type: String, required: true, trim: true, maxlength: 100 },
    semester: { type: String, required: true, trim: true, maxlength: 40 },
    examSession: { type: String, required: true, trim: true, maxlength: 50 },
    subject: { type: String, required: true, trim: true, maxlength: 100 },
    paperCode: { type: String, trim: true, maxlength: 40, default: "Not provided" },
    paperCount: { type: Number, required: true, min: 1, max: 5 },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    documents: { type: [{ type: String, maxlength: 255 }], default: [] },
    amount: { type: Number, required: true, min: 0 },
    paymentMode: { type: String, required: true, maxlength: 60 }
  },
  { _id: false }
);

const fileSchema = new mongoose.Schema(
  {
    fileId: { type: mongoose.Schema.Types.ObjectId, required: true },
    docType: { type: String, required: true, enum: ["studentIdDocument", "marksheet", "admitCard", "feeReceipt"] },
    fileName: { type: String, required: true, maxlength: 255 },
    size: { type: Number, required: true }
  },
  { _id: false }
);

const transactionSchema = new mongoose.Schema(
  {
    transactionId: { type: String, required: true, maxlength: 80 },
    transactionTime: { type: String, required: true, maxlength: 60 }
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    provider: { type: String, enum: ["demo", "razorpay"], default: "demo" },
    status: { type: String, enum: ["pending", "paid", "refund_pending"], default: "pending" },
    orderId: { type: String, default: null, maxlength: 80 },
    paymentId: { type: String, default: null, maxlength: 80 },
    paidAt: { type: Date, default: null }
  },
  { _id: false }
);

const resultSchema = new mongoose.Schema(
  {
    previousMarks: { type: Number, required: true, min: 0, max: 100 },
    revisedMarks: { type: Number, required: true, min: 0, max: 100 },
    staffRemark: { type: String, required: true, trim: true, maxlength: 500 },
    recordedAt: { type: Date, required: true },
    recordedBy: { type: String, required: true, maxlength: 100 },
    staffId: { type: String, default: null }
  },
  { _id: false }
);

const examinerSchema = new mongoose.Schema(
  {
    staffId: { type: String, required: true },
    role: { type: String, enum: ["first", "moderator"], required: true },
    assignedAt: { type: Date, required: true }
  },
  { _id: false }
);

const revaluationRequestSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", default: null },
    application: { type: applicationSchema, required: true },
    files: { type: [fileSchema], default: [] },
    transaction: { type: transactionSchema, default: null },
    payment: { type: paymentSchema, default: () => ({}) },
    status: {
      type: String,
      required: true,
      enum: ["payment_pending", "pending_review", "in_review", "awaiting_moderation", "completed", "rejected", "withdrawn"],
      default: "payment_pending"
    },
    stage: { type: String, enum: ["first", "moderation"], default: "first" },
    officialMarks: { type: Number, default: null },
    remarks: { type: String, trim: true, maxlength: 500, default: "" },
    assignedStaffId: { type: String, default: null },
    examiners: { type: [examinerSchema], default: [] },
    assignedAt: { type: Date, default: null },
    dueAt: { type: Date, default: null },
    overdueNotifiedAt: { type: Date, default: null },
    firstResult: { type: resultSchema, default: null },
    result: { type: resultSchema, default: null },
    withdrawnAt: { type: Date, default: null },
    isSample: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now }
  },
  { timestamps: { createdAt: false, updatedAt: true } }
);

revaluationRequestSchema.index({ "application.applicationReference": 1 }, { unique: true });
revaluationRequestSchema.index({ assignedStaffId: 1, status: 1 });
revaluationRequestSchema.index({ student: 1 });
revaluationRequestSchema.index({ status: 1, dueAt: 1 });

// ---------------------------------------------------------------
// notices — revaluation notices managed by the administrator
// ---------------------------------------------------------------
const noticeSchema = new mongoose.Schema(
  {
    course: { type: String, required: true, trim: true, maxlength: 60 },
    semester: { type: String, required: true, trim: true, maxlength: 20 },
    examSession: { type: String, trim: true, maxlength: 50, default: "" },
    startDate: { type: Date, required: true },
    lastDate: { type: Date, required: true },
    details: { type: String, trim: true, maxlength: 1000, default: "" }
  },
  { timestamps: true }
);

// ---------------------------------------------------------------
// results — official marks imported by the administrator; used to
// verify applications and fill in the previous marks
// ---------------------------------------------------------------
const resultRecordSchema = new mongoose.Schema(
  {
    rollNumber: { type: String, required: true, trim: true, maxlength: 40 },
    rollNormalized: { type: String, required: true, lowercase: true, trim: true },
    studentName: { type: String, trim: true, maxlength: 100, default: "" },
    examSession: { type: String, required: true, trim: true, maxlength: 50 },
    examSessionNormalized: { type: String, required: true, lowercase: true, trim: true },
    subject: { type: String, required: true, trim: true, maxlength: 100 },
    paperCode: { type: String, required: true, trim: true, maxlength: 40 },
    paperCodeNormalized: { type: String, required: true, lowercase: true, trim: true },
    marks: { type: Number, required: true, min: 0, max: 100 }
  },
  { timestamps: true }
);

resultRecordSchema.index(
  { rollNormalized: 1, examSessionNormalized: 1, paperCodeNormalized: 1 },
  { unique: true }
);

const Student = mongoose.model("Student", studentSchema);
const Staff = mongoose.model("Staff", staffSchema);
const RevaluationRequest = mongoose.model("RevaluationRequest", revaluationRequestSchema);
// ---------------------------------------------------------------
// feedbacks — suggestions and problems reported from the website
// ---------------------------------------------------------------
const FEEDBACK_CATEGORIES = [
  "Website and design",
  "Application process",
  "Payment",
  "Email and notifications",
  "Problem or error",
  "Suggestion",
  "Other"
];

const feedbackSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 100, default: "" },
    email: { type: String, trim: true, lowercase: true, maxlength: 254, default: "" },
    category: { type: String, required: true, enum: FEEDBACK_CATEGORIES },
    rating: { type: Number, required: true, min: 1, max: 5 },
    message: { type: String, required: true, trim: true, minlength: 10, maxlength: 1000 },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", default: null },
    reviewed: { type: Boolean, default: false }
  },
  { timestamps: true }
);

const Notice = mongoose.model("Notice", noticeSchema);
const Feedback = mongoose.model("Feedback", feedbackSchema);
const ResultRecord = mongoose.model("ResultRecord", resultRecordSchema);

module.exports = { Student, Staff, RevaluationRequest, Notice, ResultRecord, Feedback, FEEDBACK_CATEGORIES };
