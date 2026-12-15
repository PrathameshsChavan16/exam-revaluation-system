require("dotenv").config();

const crypto = require("node:crypto");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const express = require("express");
const rateLimit = require("express-rate-limit");
const helmet = require("helmet");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const multer = require("multer");
const config = require("./server/config");
const mailer = require("./server/mailer");
const { track: trackPublicUrl, publicUrl } = require("./server/public-url");
const payments = require("./server/payments");
const { validateStudentDetails } = require("./server/student-validation");
const {
  validateApplication,
  validateUploadedFiles,
  validateResult,
  validatePassword,
  validateResultRow,
  DOCUMENT_TYPES
} = require("./server/request-validation");
const { Student, Staff, RevaluationRequest, Notice, ResultRecord, Feedback, FEEDBACK_CATEGORIES } = require("./server/models");
const { seedDatabase } = require("./server/seed");

const app = express();
const jwtSecret = process.env.JWT_SECRET;
const mongoUri = process.env.MONGODB_URI;
const tokenLifetimeSeconds = 60 * 60 * 24;
const studentCookieName = "ers_session";
const staffCookieName = "ers_staff_session";
const websiteDirectory = path.join(__dirname, "public");
const referencePattern = /^(ERS|DEMO)-APP-[A-Z0-9-]{3,50}$/;

if (!mongoUri) {
  throw new Error("MONGODB_URI must be set in the environment.");
}

if (!jwtSecret || Buffer.byteLength(jwtSecret) < 32) {
  throw new Error("JWT_SECRET must be set to a random secret of at least 32 bytes.");
}

// Behind HTTPS hosting (Render, Railway, Hostinger Node, Nginx) the proxy sets X-Forwarded-*.
// On a laptop, a tunnel (VS Code port forwarding, ngrok) connects from 127.0.0.1, so trust only that.
if (config.isProduction || process.env.TRUST_PROXY === "true") {
  app.set("trust proxy", 1);
} else {
  app.set("trust proxy", "loopback");
}

const razorpayOn = config.paymentProvider === "razorpay";
app.disable("x-powered-by");
app.use(trackPublicUrl);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        "script-src": ["'self'", ...(razorpayOn ? ["https://checkout.razorpay.com"] : [])],
        "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        "font-src": ["'self'", "https://fonts.gstatic.com", "data:"],
        "img-src": ["'self'", "data:", ...(razorpayOn ? ["https:"] : [])],
        "connect-src": ["'self'", ...(razorpayOn ? ["https://api.razorpay.com", "https://lumberjack.razorpay.com"] : [])],
        "frame-src": razorpayOn ? ["https://api.razorpay.com", "https://checkout.razorpay.com"] : ["'none'"],
        "upgrade-insecure-requests": config.isProduction ? [] : null
      }
    },
    strictTransportSecurity: config.isProduction
  })
);
app.use("/api/admin/results", express.json({ limit: "1mb" }));
app.use(express.json({ limit: "20kb" }));

// Every API call needs a live database connection.
app.use("/api", (req, res, next) => {
  if (req.path === "/health" || mongoose.connection.readyState === 1) return next();
  return res.status(503).json({ message: "The database is not connected. Please try again shortly." });
});

const cookieOptions = {
  httpOnly: true,
  secure: config.isProduction,
  sameSite: "strict",
  path: "/"
};

function limiter(windowMinutes, limit, message) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    message: { message }
  });
}

const loginLimiter = limiter(15, 10, "Too many sign-in attempts. Please wait 15 minutes and try again.");
const registrationLimiter = limiter(60, 5, "Too many accounts were created from this connection. Please try again later.");
const applicationLimiter = limiter(60, 20, "Too many applications were submitted from this connection. Please try again later.");
const verifyCodeLimiter = limiter(15, 20, "Too many verification attempts. Please wait 15 minutes and try again.");
const feedbackLimiter = limiter(60, 5, "You have sent a lot of feedback from this connection. Please try again later.");
const passwordResetLimiter = limiter(15, 5, "Too many password reset requests. Please wait 15 minutes and try again.");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxFileBytes, files: 4, fields: 4, fieldSize: 20 * 1024 },
  fileFilter(req, file, callback) {
    const allowed = DOCUMENT_TYPES.includes(file.fieldname) && /\.pdf$/i.test(file.originalname);
    callback(allowed ? null : new multer.MulterError("LIMIT_UNEXPECTED_FILE", file.fieldname), allowed);
  }
}).fields(DOCUMENT_TYPES.map((name) => ({ name, maxCount: 1 })));

const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0 }
}).single("photo");

// Detects the real image type from the first bytes, so a renamed file is not accepted.
function imageType(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

// ---------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------
function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function newToken() {
  return crypto.randomBytes(32).toString("hex");
}

function makeReference(prefix) {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

function formatIndianDateTime(date) {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(date);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Email verification is only asked for when emails can actually be sent.
function needsVerification(student) {
  return mailer.isConfigured() && config.requireEmailVerification && !student.emailVerified;
}

function newVerifyCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, "0");
}

function verifyCodeFields(code) {
  return {
    verifyCodeHash: hashToken(code),
    verifyCodeExpires: new Date(Date.now() + config.verifyCodeMinutes * 60 * 1000),
    verifyCodeAttempts: 0
  };
}

function publicStudent(student) {
  return {
    id: student.id,
    fullName: student.fullName,
    studentId: student.studentId,
    email: student.email,
    mobile: student.mobile,
    course: student.course,
    semester: student.semester,
    emailVerified: Boolean(student.emailVerified),
    photoUrl: student.photoUpdatedAt ? `/api/auth/photo?v=${new Date(student.photoUpdatedAt).getTime()}` : null,
    verificationRequired: needsVerification(student)
  };
}

function publicStaff(staff) {
  return {
    role: staff.role,
    name: staff.fullName,
    email: staff.email,
    staffId: staff.role === "staff" ? staff.staffCode : null,
    staffCode: staff.staffCode,
    passwordChanged: Boolean(staff.passwordChangedAt)
  };
}

function publicRequest(request) {
  const plain = request.toObject ? request.toObject() : request;
  return {
    application: plain.application,
    files: (plain.files || []).map((file) => ({
      fileId: String(file.fileId),
      docType: file.docType,
      fileName: file.fileName,
      size: file.size
    })),
    transaction: plain.transaction || null,
    payment: plain.payment || { provider: "demo", status: "pending" },
    status: plain.status,
    stage: plain.stage || "first",
    officialMarks: plain.officialMarks ?? null,
    remarks: plain.remarks || "",
    assignedStaffId: plain.assignedStaffId || null,
    examiners: plain.examiners || [],
    createdAt: plain.createdAt,
    assignedAt: plain.assignedAt || null,
    dueAt: plain.dueAt || null,
    firstResult: plain.firstResult || null,
    result: plain.result || null,
    withdrawnAt: plain.withdrawnAt || null,
    isSample: Boolean(plain.isSample)
  };
}

function signToken(subject, audience, claims = {}) {
  return jwt.sign(claims, jwtSecret, { subject, issuer: "ers-api", audience, expiresIn: tokenLifetimeSeconds });
}

function setCookie(response, name, token) {
  response.cookie(name, token, { ...cookieOptions, maxAge: tokenLifetimeSeconds * 1000 });
}

function clearCookie(response, name) {
  response.clearCookie(name, cookieOptions);
}

function readCookie(req, name) {
  const cookieHeader = req.headers.cookie || "";
  const tokenCookie = cookieHeader
    .split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${name}=`));
  if (!tokenCookie) return null;
  try {
    return decodeURIComponent(tokenCookie.slice(name.length + 1));
  } catch (error) {
    return null;
  }
}

function verifyCookie(req, name, audience) {
  const token = readCookie(req, name);
  if (!token) return null;
  try {
    return jwt.verify(token, jwtSecret, { issuer: "ers-api", audience });
  } catch (error) {
    return null;
  }
}

async function adminEmails() {
  const admins = await Staff.find({ role: "admin", active: true });
  return admins.map((admin) => admin.email);
}

async function staffByCode(code) {
  return code ? Staff.findOne({ staffCode: code }) : null;
}

function describe(request) {
  const a = request.application;
  return `${a.applicationReference} — ${a.subject}${a.paperCode && a.paperCode !== "Not provided" ? ` (${a.paperCode})` : ""}`;
}

// Every update email to a student ends with a link that opens this application on the student dashboard.
async function emailStudent(request, subject, body) {
  const a = request.application;
  const link = `${publicUrl()}/student-dashboard.html?ref=${encodeURIComponent(a.applicationReference)}`;
  await mailer.sendMail(
    a.email,
    `${subject} — ${a.applicationReference}`,
    `Hello ${a.studentName},\n\n${body}\n\nSign in here:\n${link}\n\n` +
      `Regards,\nExamination Cell\n${config.collegeName}`
  );
}

// ---------------------------------------------------------------
// Session middleware
// ---------------------------------------------------------------
function requireStudent(req, res, next) {
  const token = readCookie(req, studentCookieName);
  if (!token) {
    return res.status(401).json({ message: "Please sign in to continue." });
  }
  try {
    const payload = jwt.verify(token, jwtSecret, { issuer: "ers-api", audience: "ers-web" });
    req.studentId = payload.sub;
    return next();
  } catch (error) {
    clearCookie(res, studentCookieName);
    return res.status(401).json({ message: "Your session has expired. Please sign in again." });
  }
}

function requireStaff(...roles) {
  return async (req, res, next) => {
    const token = readCookie(req, staffCookieName);
    if (!token) {
      return res.status(401).json({ message: "Please sign in to the staff portal." });
    }
    let payload;
    try {
      payload = jwt.verify(token, jwtSecret, { issuer: "ers-api", audience: "ers-staff" });
    } catch (error) {
      clearCookie(res, staffCookieName);
      return res.status(401).json({ message: "Your session has expired. Please sign in again." });
    }
    try {
      const staff = await Staff.findById(payload.sub);
      if (!staff || !staff.active) {
        clearCookie(res, staffCookieName);
        return res.status(401).json({ message: "Your account is not active. Please contact the administrator." });
      }
      if (roles.length && !roles.includes(staff.role)) {
        return res.status(403).json({ message: "Your account does not have permission for this action." });
      }
      req.staff = staff;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

// ---------------------------------------------------------------
// Public configuration and notices
// ---------------------------------------------------------------
app.get("/api/config", (req, res) => {
  res.json({
    feePerPaper: config.feePerPaper,
    paymentProvider: config.paymentProvider,
    razorpayKeyId: razorpayOn ? config.razorpay.keyId : null,
    moderationThreshold: config.moderationThreshold,
    reviewTargetHours: config.reviewTargetHours,
    emailEnabled: mailer.isConfigured()
  });
});

function publicNotice(notice) {
  const now = Date.now();
  return {
    id: notice.id,
    course: notice.course,
    semester: notice.semester,
    examSession: notice.examSession,
    startDate: notice.startDate,
    lastDate: notice.lastDate,
    details: notice.details,
    isOpen: notice.startDate.getTime() <= now && now <= notice.lastDate.getTime()
  };
}

app.get("/api/notices", async (req, res, next) => {
  try {
    const notices = await Notice.find().sort({ startDate: 1, course: 1 });
    res.json({ notices: notices.map(publicNotice) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/notices/:id", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Notice not found." });
    const notice = await Notice.findById(req.params.id);
    if (!notice) return res.status(404).json({ message: "Notice not found." });
    return res.json({ notice: publicNotice(notice) });
  } catch (error) {
    return next(error);
  }
});

// ---------------------------------------------------------------
// Student authentication, email verification and password reset
// ---------------------------------------------------------------
async function sendVerificationEmail(student, token, code) {
  const link = `${publicUrl()}/api/auth/verify-email?token=${token}`;
  await mailer.sendMail(
    student.email,
    "Verify your Exam Revaluation System account",
    `Hello ${student.fullName},\n\nYour verification code is: ${code}\n\n` +
      `Enter this code on the sign-in page after you sign in. It is valid for ${config.verifyCodeMinutes} minutes.\n\n` +
      `Or open this link to verify:\n${link}\n\nIf you did not create this account, ignore this email.`
  );
}

app.post("/api/auth/register", registrationLimiter, async (req, res, next) => {
  const validationError = validateStudentDetails(req.body);
  if (validationError) {
    return res.status(400).json({ message: validationError });
  }

  const email = normalizeEmail(req.body.email);
  const studentId = req.body.studentId.trim();

  try {
    const verifyToken = newToken();
    const verifyCode = newVerifyCode();
    const passwordHash = await bcrypt.hash(req.body.password, 12);
    const student = await Student.create({
      fullName: req.body.fullName.trim(),
      studentId,
      studentIdNormalized: studentId.toLowerCase(),
      email,
      mobile: req.body.mobile.trim(),
      course: req.body.course.trim(),
      semester: Number(req.body.semester),
      passwordHash,
      verifyTokenHash: hashToken(verifyToken),
      ...verifyCodeFields(verifyCode)
    });
    if (config.requireEmailVerification) await sendVerificationEmail(student, verifyToken, verifyCode);

    setCookie(res, studentCookieName, signToken(student.id, "ers-web"));
    return res.status(201).json({ student: publicStudent(student) });
  } catch (error) {
    if (error && error.code === 11000) {
      const duplicateField = Object.keys(error.keyPattern || {})[0];
      const message = duplicateField === "studentIdNormalized"
        ? "An account with this student ID already exists."
        : "An account with this email already exists.";
      return res.status(409).json({ message });
    }
    if (error instanceof mongoose.Error.ValidationError) {
      return res.status(400).json({ message: "Some student details are invalid. Please check the form." });
    }
    return next(error);
  }
});

app.get("/api/auth/verify-email", async (req, res, next) => {
  const token = typeof req.query.token === "string" ? req.query.token : "";
  if (!/^[a-f0-9]{64}$/.test(token)) return res.redirect("/login.html?verified=0");
  try {
    const student = await Student.findOneAndUpdate(
      { verifyTokenHash: hashToken(token) },
      { $set: { emailVerified: true, verifyTokenHash: null, verifyCodeHash: null, verifyCodeExpires: null } }
    );
    return res.redirect(student ? "/login.html?verified=1" : "/login.html?verified=0");
  } catch (error) {
    return next(error);
  }
});

app.post("/api/auth/resend-verification", requireStudent, passwordResetLimiter, async (req, res, next) => {
  try {
    const student = await Student.findById(req.studentId);
    if (!student) return res.status(401).json({ message: "Please sign in again." });
    if (student.emailVerified) return res.json({ message: "Your email is already verified." });
    const token = newToken();
    const code = newVerifyCode();
    await Student.updateOne({ _id: student._id }, { $set: { verifyTokenHash: hashToken(token), ...verifyCodeFields(code) } });
    await sendVerificationEmail(student, token, code);
    return res.json({ message: "A new verification code has been emailed to you. Check your inbox and spam folder." });
  } catch (error) {
    return next(error);
  }
});

// Verify the email with the 6-digit code from the email (works even if the link cannot be opened).
app.post("/api/auth/verify-code", requireStudent, verifyCodeLimiter, async (req, res, next) => {
  const code = req.body && typeof req.body.code === "string" ? req.body.code.trim() : "";
  if (!/^\d{6}$/.test(code)) return res.status(400).json({ message: "Enter the 6-digit code from the email." });
  try {
    const student = await Student.findById(req.studentId).select("+verifyCodeHash +verifyCodeExpires +verifyCodeAttempts");
    if (!student) return res.status(401).json({ message: "Please sign in again." });
    if (student.emailVerified) return res.json({ message: "Your email is already verified.", student: publicStudent(student) });
    if (!student.verifyCodeHash || !student.verifyCodeExpires || student.verifyCodeExpires < new Date()) {
      return res.status(400).json({ message: "This code has expired. Click \"Resend code\" to get a new one." });
    }
    if (student.verifyCodeAttempts >= 5) {
      return res.status(429).json({ message: "Too many wrong codes. Click \"Resend code\" to get a new one." });
    }
    if (hashToken(code) !== student.verifyCodeHash) {
      await Student.updateOne({ _id: student._id }, { $inc: { verifyCodeAttempts: 1 } });
      const left = 4 - student.verifyCodeAttempts;
      return res.status(400).json({ message: left > 0 ? `The code is incorrect. ${left} tries left.` : "The code is incorrect. Click \"Resend code\" to get a new one." });
    }
    await Student.updateOne(
      { _id: student._id },
      { $set: { emailVerified: true, verifyTokenHash: null, verifyCodeHash: null, verifyCodeExpires: null, verifyCodeAttempts: 0 } }
    );
    student.emailVerified = true;
    return res.json({ message: "Your email address is verified. You can now apply.", student: publicStudent(student) });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/auth/login", loginLimiter, async (req, res, next) => {
  const { email, password } = req.body || {};
  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
    return res.status(400).json({ message: "Enter your email and password." });
  }
  if (email.length > 254 || Buffer.byteLength(password, "utf8") > 72) {
    return res.status(400).json({ message: "Enter a valid email and password." });
  }

  try {
    const student = await Student.findOne({ email: normalizeEmail(email) }).select("+passwordHash");
    const passwordMatches = student ? await bcrypt.compare(password, student.passwordHash) : false;
    if (!passwordMatches) {
      return res.status(401).json({ message: "Email or password is incorrect." });
    }
    setCookie(res, studentCookieName, signToken(student.id, "ers-web"));
    return res.json({ student: publicStudent(student) });
  } catch (error) {
    return next(error);
  }
});

// ---------------------------------------------------------------
// Student profile photo
// ---------------------------------------------------------------
app.post("/api/auth/photo", requireStudent, (req, res, next) => {
  photoUpload(req, res, async (uploadError) => {
    if (uploadError) {
      const message = uploadError.code === "LIMIT_FILE_SIZE" ? "The photo must be 2 MB or smaller." : "Upload one photo (JPG, PNG or WEBP).";
      return res.status(400).json({ message });
    }
    const type = req.file ? imageType(req.file.buffer) : null;
    if (!type) return res.status(400).json({ message: "Choose a JPG, PNG or WEBP photo." });
    try {
      await Student.updateOne({ _id: req.studentId }, { $set: { photoData: req.file.buffer, photoType: type, photoUpdatedAt: new Date() } });
      const student = await Student.findById(req.studentId);
      if (!student) return res.status(401).json({ message: "Please sign in again." });
      return res.json({ message: "Profile photo updated.", student: publicStudent(student) });
    } catch (error) {
      return next(error);
    }
  });
});

app.get("/api/auth/photo", requireStudent, async (req, res, next) => {
  try {
    const student = await Student.findById(req.studentId).select("+photoData +photoType");
    if (!student || !student.photoData) return res.status(404).json({ message: "No profile photo." });
    res.setHeader("Content-Type", student.photoType);
    res.setHeader("Cache-Control", "private, max-age=86400");
    return res.send(student.photoData);
  } catch (error) {
    return next(error);
  }
});

app.delete("/api/auth/photo", requireStudent, async (req, res, next) => {
  try {
    await Student.updateOne({ _id: req.studentId }, { $set: { photoData: null, photoType: null, photoUpdatedAt: null } });
    const student = await Student.findById(req.studentId);
    if (!student) return res.status(401).json({ message: "Please sign in again." });
    return res.json({ message: "Profile photo removed.", student: publicStudent(student) });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/auth/me", requireStudent, async (req, res, next) => {
  try {
    const student = await Student.findById(req.studentId);
    if (!student) {
      clearCookie(res, studentCookieName);
      return res.status(401).json({ message: "Your account could not be found. Please sign in again." });
    }
    return res.json({ student: publicStudent(student) });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/auth/logout", (req, res) => {
  clearCookie(res, studentCookieName);
  return res.status(204).end();
});

const resetMessage = { message: "If an account exists for this email, a password reset link has been sent." };

app.post("/api/auth/forgot-password", passwordResetLimiter, async (req, res, next) => {
  const email = req.body && typeof req.body.email === "string" ? req.body.email : "";
  if (!email.trim() || email.length > 254) return res.status(400).json({ message: "Enter your email address." });
  try {
    const student = await Student.findOne({ email: normalizeEmail(email) });
    if (student) {
      const token = newToken();
      await Student.updateOne(
        { _id: student._id },
        { $set: { resetTokenHash: hashToken(token), resetTokenExpires: new Date(Date.now() + 30 * 60 * 1000) } }
      );
      await mailer.sendMail(
        student.email,
        "Reset your Exam Revaluation System password",
        `Hello ${student.fullName},\n\nOpen this link within 30 minutes to choose a new password:\n` +
        `${publicUrl()}/reset-password.html?token=${token}\n\nIf you did not ask for this, you can ignore this email.`
      );
    }
    return res.json(resetMessage);
  } catch (error) {
    return next(error);
  }
});

app.post("/api/auth/reset-password", passwordResetLimiter, async (req, res, next) => {
  const { token, password } = req.body || {};
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({ message: "This reset link is invalid. Request a new one." });
  }
  const passwordError = validatePassword(password);
  if (passwordError) return res.status(400).json({ message: passwordError });
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const student = await Student.findOneAndUpdate(
      { resetTokenHash: hashToken(token), resetTokenExpires: { $gt: new Date() } },
      { $set: { passwordHash, resetTokenHash: null, resetTokenExpires: null, emailVerified: true } }
    );
    if (!student) return res.status(400).json({ message: "This reset link has expired or was already used. Request a new one." });
    clearCookie(res, studentCookieName);
    return res.json({ message: "Your password has been changed. Sign in with the new password." });
  } catch (error) {
    return next(error);
  }
});

// ---------------------------------------------------------------
// Administrator / exam staff authentication
// ---------------------------------------------------------------
app.post("/api/staff/login", loginLimiter, async (req, res, next) => {
  const { email, password, role } = req.body || {};
  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
    return res.status(400).json({ message: "Enter your email and password." });
  }
  if (role !== "admin" && role !== "staff") {
    return res.status(400).json({ message: "Choose the administrator or exam staff role." });
  }
  if (email.length > 254 || Buffer.byteLength(password, "utf8") > 72) {
    return res.status(400).json({ message: "Enter a valid email and password." });
  }
  try {
    const staff = await Staff.findOne({ email: normalizeEmail(email) }).select("+passwordHash");
    const passwordMatches = staff ? await bcrypt.compare(password, staff.passwordHash) : false;
    if (!passwordMatches || staff.role !== role) {
      return res.status(401).json({ message: "The email or password does not match the selected role." });
    }
    if (!staff.active) {
      return res.status(403).json({ message: "This account has been deactivated. Please contact the administrator." });
    }
    setCookie(res, staffCookieName, signToken(staff.id, "ers-staff", { role: staff.role }));
    return res.json({ session: publicStaff(staff) });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/staff/me", requireStaff(), (req, res) => {
  res.json({ session: publicStaff(req.staff) });
});

app.post("/api/staff/logout", (req, res) => {
  clearCookie(res, staffCookieName);
  return res.status(204).end();
});

app.post("/api/staff/change-password", loginLimiter, requireStaff(), async (req, res, next) => {
  const { currentPassword, newPassword } = req.body || {};
  const passwordError = validatePassword(newPassword);
  if (typeof currentPassword !== "string" || !currentPassword) {
    return res.status(400).json({ message: "Enter your current password." });
  }
  if (passwordError) return res.status(400).json({ message: passwordError });
  try {
    const staff = await Staff.findById(req.staff._id).select("+passwordHash");
    if (!(await bcrypt.compare(currentPassword, staff.passwordHash))) {
      return res.status(400).json({ message: "The current password is incorrect." });
    }
    staff.passwordHash = await bcrypt.hash(newPassword, 12);
    staff.passwordChangedAt = new Date();
    await staff.save();
    return res.json({ message: "Your password has been changed." });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/staff/reviewers", requireStaff("admin"), async (req, res, next) => {
  try {
    const reviewers = await Staff.find({ role: "staff", active: true }).sort({ staffCode: 1 });
    return res.json({
      staff: reviewers.map((person) => ({ id: person.staffCode, name: person.fullName, email: person.email }))
    });
  } catch (error) {
    return next(error);
  }
});

// ---------------------------------------------------------------
// Administrator: staff accounts
// ---------------------------------------------------------------
app.get("/api/admin/staff", requireStaff("admin"), async (req, res, next) => {
  try {
    const [people, workload] = await Promise.all([
      Staff.find().sort({ role: 1, staffCode: 1 }),
      RevaluationRequest.aggregate([
        { $match: { status: "in_review" } },
        { $group: { _id: "$assignedStaffId", count: { $sum: 1 } } }
      ])
    ]);
    const active = Object.fromEntries(workload.map((row) => [row._id, row.count]));
    return res.json({
      staff: people.map((person) => ({
        id: person.staffCode,
        name: person.fullName,
        email: person.email,
        role: person.role,
        active: person.active,
        activeAssignments: active[person.staffCode] || 0
      }))
    });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/admin/staff", requireStaff("admin"), async (req, res, next) => {
  const { fullName, email, password } = req.body || {};
  if (typeof fullName !== "string" || fullName.trim().length < 2 || fullName.trim().length > 100) {
    return res.status(400).json({ message: "Enter the staff member's full name." });
  }
  if (typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return res.status(400).json({ message: "Enter a valid email address." });
  }
  const passwordError = validatePassword(password);
  if (passwordError) return res.status(400).json({ message: passwordError });
  try {
    const codes = await Staff.find({ staffCode: /^staff-\d+$/ }).select("staffCode");
    const next = codes.reduce((max, item) => Math.max(max, Number(item.staffCode.split("-")[1])), 0) + 1;
    const staff = await Staff.create({
      staffCode: `staff-${String(next).padStart(2, "0")}`,
      fullName: fullName.trim(),
      email: normalizeEmail(email),
      role: "staff",
      passwordHash: await bcrypt.hash(password, 12)
    });
    await mailer.sendMail(
      staff.email,
      "Your Exam Revaluation System staff account",
      `Hello ${staff.fullName},\n\nAn exam staff account has been created for you.\nSign in at ${publicUrl()}/admin-login.html ` +
      `with this email and the temporary password given by the administrator, then change your password.`
    );
    return res.status(201).json({ staff: { id: staff.staffCode, name: staff.fullName, email: staff.email, role: staff.role, active: true } });
  } catch (error) {
    if (error && error.code === 11000) return res.status(409).json({ message: "A staff account with this email already exists." });
    return next(error);
  }
});

app.patch("/api/admin/staff/:code", requireStaff("admin"), async (req, res, next) => {
  const active = req.body && req.body.active;
  if (typeof active !== "boolean") return res.status(400).json({ message: "Choose active or inactive." });
  try {
    const staff = await Staff.findOne({ staffCode: String(req.params.code) });
    if (!staff) return res.status(404).json({ message: "Staff account not found." });
    if (staff.role === "admin") return res.status(400).json({ message: "The administrator account cannot be deactivated." });
    staff.active = active;
    await staff.save();
    const openWork = await RevaluationRequest.countDocuments({ assignedStaffId: staff.staffCode, status: "in_review" });
    return res.json({ staff: { id: staff.staffCode, active: staff.active }, openAssignments: openWork });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/admin/staff/:code/reset-password", requireStaff("admin"), async (req, res, next) => {
  const passwordError = validatePassword(req.body && req.body.password);
  if (passwordError) return res.status(400).json({ message: passwordError });
  try {
    const staff = await Staff.findOne({ staffCode: String(req.params.code), role: "staff" });
    if (!staff) return res.status(404).json({ message: "Staff account not found." });
    staff.passwordHash = await bcrypt.hash(req.body.password, 12);
    staff.passwordChangedAt = null;
    await staff.save();
    return res.json({ message: `Temporary password set for ${staff.fullName}.` });
  } catch (error) {
    return next(error);
  }
});

// ---------------------------------------------------------------
// Administrator: notices
// ---------------------------------------------------------------
function readNoticeBody(body) {
  const b = body || {};
  const startDate = new Date(b.startDate);
  const lastDate = new Date(b.lastDate);
  if (typeof b.course !== "string" || !b.course.trim() || b.course.length > 60) return { error: "Enter the course." };
  if (typeof b.semester !== "string" || !b.semester.trim() || b.semester.length > 20) return { error: "Enter the semester." };
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(lastDate.getTime())) return { error: "Enter valid start and last dates." };
  if (lastDate < startDate) return { error: "The last date must be on or after the start date." };
  if (b.details !== undefined && (typeof b.details !== "string" || b.details.length > 1000)) return { error: "Details are too long." };
  lastDate.setHours(23, 59, 59, 999);
  return {
    value: {
      course: b.course.trim(),
      semester: b.semester.trim(),
      examSession: typeof b.examSession === "string" ? b.examSession.trim().slice(0, 50) : "",
      startDate,
      lastDate,
      details: (b.details || "").trim()
    }
  };
}

// ---------------------------------------------------------------
// Feedback — anyone can send it from the home page; the admin reads it on the dashboard
// ---------------------------------------------------------------
function publicFeedback(item) {
  return {
    id: item.id,
    name: item.name,
    email: item.email,
    category: item.category,
    rating: item.rating,
    message: item.message,
    fromStudent: Boolean(item.student),
    reviewed: item.reviewed,
    createdAt: item.createdAt
  };
}

app.get("/api/feedback/categories", (req, res) => res.json({ categories: FEEDBACK_CATEGORIES }));

app.post("/api/feedback", feedbackLimiter, async (req, res, next) => {
  const body = req.body || {};
  // "website" is a hidden field that people never see; automatic spam bots fill it in
  if (body.website) return res.status(201).json({ message: "Thank you for your feedback." });

  const text = (value) => (typeof value === "string" ? value.trim() : "");
  const name = text(body.name);
  const email = text(body.email).toLowerCase();
  const message = text(body.message);
  const rating = Number(body.rating);
  if (!FEEDBACK_CATEGORIES.includes(body.category)) return res.status(400).json({ message: "Choose what your feedback is about." });
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ message: "Choose a rating from 1 to 5 stars." });
  if (message.length < 10 || message.length > 1000) return res.status(400).json({ message: "Write your feedback in 10 to 1000 characters." });
  if (name.length > 100) return res.status(400).json({ message: "The name is too long." });
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return res.status(400).json({ message: "Enter a valid email address or leave it empty." });

  try {
    const studentPayload = verifyCookie(req, studentCookieName, "ers-web");
    const student = studentPayload ? await Student.findById(studentPayload.sub) : null;
    await Feedback.create({
      name: name || (student ? student.fullName : ""),
      email: email || (student ? student.email : ""),
      category: body.category,
      rating,
      message,
      student: student ? student._id : null
    });
    return res.status(201).json({ message: "Thank you for your feedback. It helps us improve the portal." });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/admin/feedback", requireStaff("admin"), async (req, res, next) => {
  try {
    const items = await Feedback.find().sort({ createdAt: -1 }).limit(300);
    const ratings = items.map((item) => item.rating);
    return res.json({
      feedback: items.map(publicFeedback),
      summary: {
        total: items.length,
        unread: items.filter((item) => !item.reviewed).length,
        averageRating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null
      }
    });
  } catch (error) {
    return next(error);
  }
});

app.patch("/api/admin/feedback/:id", requireStaff("admin"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Feedback not found." });
  if (typeof (req.body && req.body.reviewed) !== "boolean") return res.status(400).json({ message: "Choose reviewed or not reviewed." });
  try {
    const result = await Feedback.updateOne({ _id: req.params.id }, { $set: { reviewed: req.body.reviewed } });
    if (!result.matchedCount) return res.status(404).json({ message: "Feedback not found." });
    return res.json({ message: req.body.reviewed ? "Marked as reviewed." : "Marked as new." });
  } catch (error) {
    return next(error);
  }
});

app.delete("/api/admin/feedback/:id", requireStaff("admin"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Feedback not found." });
  try {
    const result = await Feedback.deleteOne({ _id: req.params.id });
    if (!result.deletedCount) return res.status(404).json({ message: "Feedback not found." });
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

app.post("/api/admin/notices", requireStaff("admin"), async (req, res, next) => {
  const { error, value } = readNoticeBody(req.body);
  if (error) return res.status(400).json({ message: error });
  try {
    const notice = await Notice.create(value);
    return res.status(201).json({ notice: publicNotice(notice) });
  } catch (err) {
    return next(err);
  }
});

app.put("/api/admin/notices/:id", requireStaff("admin"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Notice not found." });
  const { error, value } = readNoticeBody(req.body);
  if (error) return res.status(400).json({ message: error });
  try {
    const notice = await Notice.findByIdAndUpdate(req.params.id, { $set: value }, { new: true });
    if (!notice) return res.status(404).json({ message: "Notice not found." });
    return res.json({ notice: publicNotice(notice) });
  } catch (err) {
    return next(err);
  }
});

app.delete("/api/admin/notices/:id", requireStaff("admin"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Notice not found." });
  try {
    const deleted = await Notice.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ message: "Notice not found." });
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------
// Administrator: official results (used to verify applications)
// ---------------------------------------------------------------
app.post("/api/admin/results", requireStaff("admin"), async (req, res, next) => {
  const rows = req.body && req.body.rows;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 5000) {
    return res.status(400).json({ message: "Send between 1 and 5000 result rows." });
  }
  const errors = [];
  const operations = [];
  rows.forEach((row, index) => {
    const problem = validateResultRow(row);
    if (problem) {
      if (errors.length < 20) errors.push({ row: index + 1, message: problem });
      return;
    }
    const key = {
      rollNormalized: row.rollNumber.trim().toLowerCase(),
      examSessionNormalized: row.examSession.trim().toLowerCase(),
      paperCodeNormalized: row.paperCode.trim().toLowerCase()
    };
    operations.push({
      updateOne: {
        filter: key,
        update: {
          $set: {
            ...key,
            rollNumber: row.rollNumber.trim(),
            studentName: typeof row.studentName === "string" ? row.studentName.trim().slice(0, 100) : "",
            examSession: row.examSession.trim(),
            subject: row.subject.trim(),
            paperCode: row.paperCode.trim(),
            marks: Number(row.marks)
          }
        },
        upsert: true
      }
    });
  });
  try {
    if (operations.length) await ResultRecord.bulkWrite(operations, { ordered: false });
    return res.json({ imported: operations.length, rejected: rows.length - operations.length, errors });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/admin/results/summary", requireStaff("admin"), async (req, res, next) => {
  try {
    const sessions = await ResultRecord.aggregate([
      { $group: { _id: "$examSession", count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]);
    return res.json({ sessions: sessions.map((row) => ({ examSession: row._id, count: row.count })) });
  } catch (error) {
    return next(error);
  }
});

app.delete("/api/admin/results", requireStaff("admin"), async (req, res, next) => {
  const session = typeof req.query.examSession === "string" ? req.query.examSession.trim().toLowerCase() : "";
  if (!session) return res.status(400).json({ message: "Choose the exam session to remove." });
  try {
    const result = await ResultRecord.deleteMany({ examSessionNormalized: session });
    return res.json({ deleted: result.deletedCount });
  } catch (error) {
    return next(error);
  }
});

// ---------------------------------------------------------------
// Revaluation requests — student side
// ---------------------------------------------------------------
function documentsBucket() {
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "documents" });
}

function storePdf(bucket, file, metadata) {
  return new Promise((resolve, reject) => {
    const safeName = file.originalname.replace(/[^\w.\- ]+/g, "_").slice(0, 120);
    const stream = bucket.openUploadStream(safeName, { metadata, contentType: "application/pdf" });
    stream.once("error", reject);
    stream.once("finish", () => resolve({ fileId: stream.id, fileName: safeName, size: file.size }));
    stream.end(file.buffer);
  });
}

function runUpload(req, res) {
  return new Promise((resolve) => {
    upload(req, res, (error) => {
      if (!error) return resolve(null);
      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") return resolve("Each PDF must be 5 MB or smaller.");
        if (error.code === "LIMIT_UNEXPECTED_FILE") return resolve("Only the listed PDF documents can be uploaded.");
        return resolve("The uploaded files could not be read.");
      }
      return resolve("The uploaded files could not be read.");
    });
  });
}

// Student: submit the application with its PDF documents. Payment comes next.
app.post("/api/requests", applicationLimiter, requireStudent, async (req, res, next) => {
  const uploadError = await runUpload(req, res);
  if (uploadError) return res.status(400).json({ message: uploadError });

  let application;
  try {
    application = JSON.parse(req.body.application || "null");
  } catch (error) {
    return res.status(400).json({ message: "Application details are missing." });
  }
  const validationError = validateApplication(application, config.feePerPaper) || validateUploadedFiles(req.files);
  if (validationError) return res.status(400).json({ message: validationError });

  try {
    const student = await Student.findById(req.studentId);
    if (!student) {
      clearCookie(res, studentCookieName);
      return res.status(401).json({ message: "Your account could not be found. Please sign in again." });
    }
    if (needsVerification(student)) {
      return res.status(403).json({ message: "Verify your email address before applying. Enter the 6-digit code from the email on the sign-in page." });
    }
    if (application.rollNumber.trim().toLowerCase() !== student.studentIdNormalized) {
      return res.status(400).json({ message: "The roll number must match the student ID on your account." });
    }

    const examSession = application.examSession.trim();
    const paperCode = (application.paperCode || "").trim();
    const subject = application.subject.trim();

    // Verify against the official results when the exam cell has imported them for this session.
    let officialMarks = null;
    const sessionKey = examSession.toLowerCase();
    if (await ResultRecord.exists({ examSessionNormalized: sessionKey })) {
      const filter = { rollNormalized: student.studentIdNormalized, examSessionNormalized: sessionKey };
      if (paperCode) filter.paperCodeNormalized = paperCode.toLowerCase();
      else filter.subject = new RegExp(`^${escapeRegex(subject)}$`, "i");
      const record = await ResultRecord.findOne(filter);
      if (!record) {
        return res.status(400).json({
          message: `No official result was found for roll number ${student.studentId}, ${paperCode || subject}, ${examSession}. Check the details on your marksheet.`
        });
      }
      officialMarks = record.marks;
    }

    // One active application per paper.
    const duplicate = await RevaluationRequest.findOne({
      student: student._id,
      "application.examSession": new RegExp(`^${escapeRegex(examSession)}$`, "i"),
      ...(paperCode
        ? { "application.paperCode": new RegExp(`^${escapeRegex(paperCode)}$`, "i") }
        : { "application.subject": new RegExp(`^${escapeRegex(subject)}$`, "i") }),
      status: { $nin: ["rejected", "withdrawn"] }
    });
    if (duplicate) {
      return res.status(409).json({
        message: `You already have an application for this paper (${duplicate.application.applicationReference}).`,
        reference: duplicate.application.applicationReference,
        status: duplicate.status
      });
    }

    const reference = makeReference("ERS-APP");
    const bucket = documentsBucket();
    const stored = [];
    for (const type of DOCUMENT_TYPES) {
      const file = req.files[type] && req.files[type][0];
      if (!file) continue;
      const saved = await storePdf(bucket, file, { reference, studentId: student.id, docType: type });
      stored.push({ ...saved, docType: type });
    }

    const now = new Date();
    const request = await RevaluationRequest.create({
      student: student._id,
      application: {
        applicationReference: reference,
        submittedAt: formatIndianDateTime(now),
        studentName: student.fullName,
        rollNumber: student.studentId,
        email: student.email,
        phone: application.phone.trim(),
        course: application.course.trim(),
        semester: application.semester,
        examSession,
        subject,
        paperCode: paperCode || "Not provided",
        paperCount: application.paperCount,
        reason: application.reason.trim(),
        documents: stored.map((file) => file.fileName),
        amount: application.paperCount * config.feePerPaper,
        paymentMode: application.paymentMode
      },
      files: stored,
      payment: { provider: config.paymentProvider, status: "pending" },
      status: "payment_pending",
      officialMarks,
      createdAt: now
    });
    return res.status(201).json({ request: publicRequest(request) });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return res.status(400).json({ message: "Some application details are invalid. Please check the form." });
    }
    return next(error);
  }
});

app.get("/api/requests/mine", requireStudent, async (req, res, next) => {
  try {
    const requests = await RevaluationRequest.find({ student: req.studentId }).sort({ createdAt: -1 });
    return res.json({ requests: requests.map(publicRequest) });
  } catch (error) {
    return next(error);
  }
});

function referenceParam(req) {
  const reference = String(req.params.reference || "");
  return referencePattern.test(reference) ? reference : null;
}

app.get("/api/requests/mine/:reference", requireStudent, async (req, res, next) => {
  const reference = referenceParam(req);
  if (!reference) return res.status(400).json({ message: "The application reference is invalid." });
  try {
    const request = await RevaluationRequest.findOne({ "application.applicationReference": reference, student: req.studentId });
    if (!request) return res.status(404).json({ message: "Application not found." });
    return res.json({ request: publicRequest(request) });
  } catch (error) {
    return next(error);
  }
});

async function markPaid(reference, studentId, details) {
  const now = new Date();
  const updated = await RevaluationRequest.findOneAndUpdate(
    { "application.applicationReference": reference, student: studentId, status: "payment_pending" },
    {
      $set: {
        status: "pending_review",
        transaction: { transactionId: details.transactionId, transactionTime: formatIndianDateTime(now) },
        "payment.status": "paid",
        "payment.provider": details.provider,
        "payment.paymentId": details.paymentId || null,
        "payment.paidAt": now
      }
    },
    { new: true }
  );
  if (updated) {
    await emailStudent(updated, "Revaluation application received",
      `We have received your revaluation application and fee of ₹${updated.application.amount}.\n` +
      `Application: ${describe(updated)}\nTransaction: ${details.transactionId}\n\n` +
      "The examination cell will now verify your documents.");
    const admins = await adminEmails();
    await mailer.sendMail(admins.join(","), `New revaluation application ${reference}`, `A new paid application is waiting for review: ${describe(updated)}.`);
  }
  return updated;
}

// Test checkout (used only when Razorpay keys are not configured).
app.post("/api/payments/:reference/demo", requireStudent, async (req, res, next) => {
  const reference = referenceParam(req);
  if (!reference) return res.status(400).json({ message: "The application reference is invalid." });
  if (config.paymentProvider !== "demo") return res.status(400).json({ message: "Test checkout is disabled because online payment is enabled." });
  if (!req.body || req.body.code !== "123456") return res.status(400).json({ message: "Code did not match. Enter the test code shown on the page." });
  try {
    const updated = await markPaid(reference, req.studentId, { provider: "demo", transactionId: makeReference("ERS-TXN") });
    if (!updated) return res.status(409).json({ message: "This application is not waiting for payment." });
    return res.json({ request: publicRequest(updated) });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/payments/:reference/order", requireStudent, async (req, res, next) => {
  const reference = referenceParam(req);
  if (!reference) return res.status(400).json({ message: "The application reference is invalid." });
  if (!razorpayOn) return res.status(400).json({ message: "Online payment is not configured on this server." });
  try {
    const request = await RevaluationRequest.findOne({
      "application.applicationReference": reference,
      student: req.studentId,
      status: "payment_pending"
    });
    if (!request) return res.status(409).json({ message: "This application is not waiting for payment." });
    const order = await payments.createRazorpayOrder(request.application.amount, reference, { reference });
    request.payment.orderId = order.id;
    request.payment.provider = "razorpay";
    await request.save();
    return res.json({
      keyId: config.razorpay.keyId,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      name: request.application.studentName,
      email: request.application.email,
      contact: request.application.phone
    });
  } catch (error) {
    if (/Razorpay/.test(error.message)) return res.status(502).json({ message: error.message });
    return next(error);
  }
});

app.post("/api/payments/:reference/verify", requireStudent, async (req, res, next) => {
  const reference = referenceParam(req);
  if (!reference) return res.status(400).json({ message: "The application reference is invalid." });
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
  try {
    const request = await RevaluationRequest.findOne({ "application.applicationReference": reference, student: req.studentId });
    if (!request || request.payment.orderId !== orderId) return res.status(400).json({ message: "This payment does not belong to the application." });
    if (!payments.isValidRazorpaySignature(orderId, paymentId, signature)) {
      return res.status(400).json({ message: "The payment could not be verified. If money was deducted, contact the exam cell with your payment ID." });
    }
    const updated = await markPaid(reference, req.studentId, { provider: "razorpay", transactionId: paymentId, paymentId });
    if (!updated) return res.status(409).json({ message: "This application is not waiting for payment." });
    return res.json({ request: publicRequest(updated) });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/requests/:reference/withdraw", requireStudent, async (req, res, next) => {
  const reference = referenceParam(req);
  if (!reference) return res.status(400).json({ message: "The application reference is invalid." });
  try {
    const request = await RevaluationRequest.findOne({
      "application.applicationReference": reference,
      student: req.studentId,
      status: { $in: ["payment_pending", "pending_review"] }
    });
    if (!request) return res.status(409).json({ message: "Only applications that are not yet under review can be withdrawn." });
    request.status = "withdrawn";
    request.withdrawnAt = new Date();
    if (request.payment && request.payment.status === "paid") request.payment.status = "refund_pending";
    request.remarks = "Withdrawn by the student.";
    await request.save();
    await emailStudent(request, "Application withdrawn",
      `Your revaluation application ${describe(request)} has been withdrawn.` +
      (request.payment.status === "refund_pending" ? " The exam cell will process the fee refund." : ""));
    return res.json({ request: publicRequest(request) });
  } catch (error) {
    return next(error);
  }
});

// ---------------------------------------------------------------
// Revaluation requests — administrator and exam staff side
// ---------------------------------------------------------------
app.get("/api/requests", requireStaff("admin", "staff"), async (req, res, next) => {
  try {
    const visible = { status: { $ne: "payment_pending" } };
    const filter = req.staff.role === "admin"
      ? visible
      : { ...visible, $or: [{ assignedStaffId: req.staff.staffCode }, { "examiners.staffId": req.staff.staffCode }] };
    const requests = await RevaluationRequest.find(filter).sort({ createdAt: -1 });
    return res.json({ requests: requests.map(publicRequest) });
  } catch (error) {
    return next(error);
  }
});

async function notifyAssignment(request, reviewer, label) {
  await mailer.sendMail(
    reviewer.email,
    `${label}: ${request.application.applicationReference}`,
    `Hello ${reviewer.fullName},\n\n${describe(request)} has been assigned to you (${label.toLowerCase()}).\n` +
    `Please complete the review by ${formatIndianDateTime(request.dueAt)}.\nOpen ${publicUrl()}/staff-panel.html`
  );
}

// Admin: approve and assign the first examiner, or assign the moderator (second examiner).
app.post("/api/requests/:reference/approve", requireStaff("admin"), async (req, res, next) => {
  const reference = referenceParam(req);
  if (!reference) return res.status(400).json({ message: "The application reference is invalid." });
  const staffId = req.body && req.body.staffId;
  if (typeof staffId !== "string") return res.status(400).json({ message: "Choose a staff member." });

  try {
    const reviewer = await Staff.findOne({ staffCode: staffId, role: "staff", active: true });
    if (!reviewer) return res.status(400).json({ message: "The selected staff member was not found or is inactive." });
    const request = await RevaluationRequest.findOne({ "application.applicationReference": reference });
    if (!request) return res.status(404).json({ message: "That request is no longer available. Refresh the panel and try again." });
    if (!["pending_review", "awaiting_moderation"].includes(request.status)) {
      return res.status(409).json({ message: "Only requests awaiting review or moderation can be assigned." });
    }
    const moderation = request.status === "awaiting_moderation";
    if (moderation && request.firstResult && request.firstResult.staffId === reviewer.staffCode) {
      return res.status(400).json({ message: "Choose a different examiner for moderation." });
    }

    const assignedAt = new Date();
    const dueAt = new Date(assignedAt.getTime() + config.reviewTargetHours * 60 * 60 * 1000);
    const updated = await RevaluationRequest.findOneAndUpdate(
      { _id: request._id, status: request.status },
      {
        $set: {
          status: "in_review",
          stage: moderation ? "moderation" : "first",
          assignedStaffId: reviewer.staffCode,
          assignedAt,
          dueAt,
          overdueNotifiedAt: null,
          remarks: moderation ? "Sent for moderation by a second examiner." : "Approved and assigned for revaluation."
        },
        $push: { examiners: { staffId: reviewer.staffCode, role: moderation ? "moderator" : "first", assignedAt } }
      },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(409).json({ message: "This request was changed by someone else. Refresh and try again." });
    await notifyAssignment(updated, reviewer, moderation ? "Moderation assigned" : "Revaluation assigned");
    if (!moderation) {
      await emailStudent(updated, "Application approved",
        `Your revaluation application ${describe(updated)} has been verified and sent to an examiner for re-checking.\n` +
        `Expected review by: ${formatIndianDateTime(updated.dueAt)}`);
    }
    return res.json({ request: publicRequest(updated) });
  } catch (error) {
    return next(error);
  }
});

// Admin: move an in-review request to another examiner (e.g. overdue or staff on leave).
app.post("/api/requests/:reference/reassign", requireStaff("admin"), async (req, res, next) => {
  const reference = referenceParam(req);
  if (!reference) return res.status(400).json({ message: "The application reference is invalid." });
  const staffId = req.body && req.body.staffId;
  try {
    const reviewer = await Staff.findOne({ staffCode: String(staffId), role: "staff", active: true });
    if (!reviewer) return res.status(400).json({ message: "The selected staff member was not found or is inactive." });
    const request = await RevaluationRequest.findOne({ "application.applicationReference": reference, status: "in_review" });
    if (!request) return res.status(409).json({ message: "Only requests that are in review can be reassigned." });
    if (request.assignedStaffId === reviewer.staffCode) return res.status(400).json({ message: "This examiner already has the request." });
    if (request.stage === "moderation" && request.firstResult && request.firstResult.staffId === reviewer.staffCode) {
      return res.status(400).json({ message: "The first examiner cannot also moderate this request." });
    }
    const assignedAt = new Date();
    request.assignedStaffId = reviewer.staffCode;
    request.assignedAt = assignedAt;
    request.dueAt = new Date(assignedAt.getTime() + config.reviewTargetHours * 60 * 60 * 1000);
    request.overdueNotifiedAt = null;
    request.examiners.push({ staffId: reviewer.staffCode, role: request.stage === "moderation" ? "moderator" : "first", assignedAt });
    request.remarks = `Reassigned to ${reviewer.fullName}.`;
    await request.save();
    await notifyAssignment(request, reviewer, "Revaluation reassigned");
    return res.json({ request: publicRequest(request) });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/requests/:reference/reject", requireStaff("admin"), async (req, res, next) => {
  const reference = referenceParam(req);
  if (!reference) return res.status(400).json({ message: "The application reference is invalid." });
  const remarks = typeof (req.body && req.body.remarks) === "string" ? req.body.remarks.trim() : "";
  if (!remarks || remarks.length > 500) {
    return res.status(400).json({ message: "Enter a rejection remark (up to 500 characters)." });
  }
  try {
    const updated = await RevaluationRequest.findOneAndUpdate(
      { "application.applicationReference": reference, status: "pending_review" },
      { $set: { status: "rejected", remarks, "payment.status": "refund_pending" } },
      { new: true, runValidators: true }
    );
    if (!updated) {
      const exists = await RevaluationRequest.exists({ "application.applicationReference": reference });
      return exists
        ? res.status(409).json({ message: "Only requests awaiting review can be rejected." })
        : res.status(404).json({ message: "That request is no longer available. Refresh the panel and try again." });
    }
    await emailStudent(updated, "Application rejected",
      `Your revaluation application ${describe(updated)} was rejected.\nReason: ${remarks}\nThe exam cell will process the fee refund.`);
    return res.json({ request: publicRequest(updated) });
  } catch (error) {
    return next(error);
  }
});

// Staff: record marks. A large change goes to a second examiner (moderation) before it is final.
app.post("/api/requests/:reference/result", requireStaff("staff"), async (req, res, next) => {
  const reference = referenceParam(req);
  if (!reference) return res.status(400).json({ message: "The application reference is invalid." });
  const validationError = validateResult(req.body);
  if (validationError) return res.status(400).json({ message: validationError });

  try {
    const request = await RevaluationRequest.findOne({
      "application.applicationReference": reference,
      assignedStaffId: req.staff.staffCode,
      status: "in_review"
    });
    if (!request) {
      return res.status(409).json({ message: "This request is not assigned to your account or is no longer open for marks entry." });
    }

    const previousMarks = request.officialMarks ?? (request.firstResult ? request.firstResult.previousMarks : Number(req.body.previousMarks));
    const entry = {
      previousMarks,
      revisedMarks: Number(req.body.revisedMarks),
      staffRemark: req.body.staffRemark.trim(),
      recordedAt: new Date(),
      recordedBy: req.staff.fullName,
      staffId: req.staff.staffCode
    };

    const needsModeration = request.stage === "first" &&
      Math.abs(entry.revisedMarks - entry.previousMarks) >= config.moderationThreshold;

    const update = needsModeration
      ? { status: "awaiting_moderation", firstResult: entry, assignedStaffId: null, dueAt: null, remarks: `Change of ${Math.abs(entry.revisedMarks - entry.previousMarks)} marks needs moderation by a second examiner.` }
      : {
        status: "completed",
        result: entry,
        ...(request.stage === "first" ? { firstResult: entry } : {}),
        remarks: request.stage === "moderation" ? "Review completed after moderation." : "Review completed."
      };

    const updated = await RevaluationRequest.findOneAndUpdate(
      { _id: request._id, status: "in_review", assignedStaffId: req.staff.staffCode },
      { $set: update },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(409).json({ message: "This request was changed by someone else. Refresh and try again." });

    if (needsModeration) {
      const admins = await adminEmails();
      await mailer.sendMail(admins.join(","), `Moderation needed — ${reference}`,
        `${describe(updated)}: marks changed from ${entry.previousMarks} to ${entry.revisedMarks}. Assign a second examiner.`);
      await emailStudent(updated, "Answer paper re-checked",
        `The examiner has re-checked ${describe(updated)}.\n` +
        "Because the change in marks is large, a second examiner will confirm it before the result is final. " +
        "You will get another email with your final marks.");
    } else {
      await emailStudent(updated, "Revaluation marks updated",
        `Your revaluation marks for ${describe(updated)} have been updated by the Examination Cell of ${config.collegeName}.\n\n` +
        "Please sign in to your student account to check your marks and further details.");
    }
    return res.json({ request: publicRequest(updated), moderation: needsModeration });
  } catch (error) {
    return next(error);
  }
});

// Uploaded PDF: the owner student, the administrator, or an examiner of that request.
app.get("/api/documents/:fileId", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.fileId)) return res.status(404).json({ message: "Document not found." });
  try {
    const fileId = new mongoose.Types.ObjectId(req.params.fileId);
    const request = await RevaluationRequest.findOne({ "files.fileId": fileId });
    if (!request) return res.status(404).json({ message: "Document not found." });

    let allowed = false;
    const staffPayload = verifyCookie(req, staffCookieName, "ers-staff");
    if (staffPayload) {
      const staff = await Staff.findById(staffPayload.sub);
      if (staff && staff.active) {
        allowed = staff.role === "admin" ||
          request.assignedStaffId === staff.staffCode ||
          request.examiners.some((examiner) => examiner.staffId === staff.staffCode);
      }
    }
    const studentPayload = !allowed && verifyCookie(req, studentCookieName, "ers-web");
    if (studentPayload && String(request.student) === studentPayload.sub) allowed = true;
    if (!allowed) return res.status(403).json({ message: "You do not have access to this document." });

    const file = request.files.find((item) => String(item.fileId) === String(fileId));
    res.removeHeader("Content-Security-Policy");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${file.fileName.replace(/"/g, "")}"`);
    res.setHeader("Cache-Control", "private, no-store");
    documentsBucket().openDownloadStream(fileId)
      .on("error", () => { if (!res.headersSent) res.status(404).end(); else res.end(); })
      .pipe(res);
    return undefined;
  } catch (error) {
    return next(error);
  }
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", database: mongoose.connection.readyState === 1 ? "connected" : "disconnected" });
});

app.use(express.static(websiteDirectory, { index: "index.html" }));

app.use("/api", (req, res) => {
  res.status(404).json({ message: "API endpoint not found." });
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }
  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    return res.status(400).json({ message: "Request body must contain valid JSON." });
  }
  if (error && error.type === "entity.too.large") {
    return res.status(413).json({ message: "The request is too large." });
  }
  console.error("Request failed:", error);
  return res.status(500).json({ message: "The server could not complete your request." });
});

// ---------------------------------------------------------------
// Overdue reminders — checked every 10 minutes
// ---------------------------------------------------------------
async function sendOverdueReminders() {
  if (mongoose.connection.readyState !== 1) return;
  const overdue = await RevaluationRequest.find({ status: "in_review", dueAt: { $lt: new Date() }, overdueNotifiedAt: null });
  if (!overdue.length) return;
  const admins = await adminEmails();
  for (const request of overdue) {
    const reviewer = await staffByCode(request.assignedStaffId);
    const text = `${describe(request)} passed its review target of ${formatIndianDateTime(request.dueAt)}` +
      `${reviewer ? ` (examiner: ${reviewer.fullName})` : ""}. The administrator can reassign it from the dashboard.`;
    await mailer.sendMail([reviewer && reviewer.email, ...admins].filter(Boolean).join(","), `Overdue review — ${request.application.applicationReference}`, text);
    await RevaluationRequest.updateOne({ _id: request._id }, { $set: { overdueNotifiedAt: new Date() } });
  }
}

async function startServer() {
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  console.log(`Connected to MongoDB database "${mongoose.connection.name}".`);
  await Promise.all([Student.init(), Staff.init(), RevaluationRequest.init(), Notice.init(), ResultRecord.init()]);
  await seedDatabase();
  console.log(`Payments: ${config.paymentProvider === "razorpay" ? "Razorpay online payment" : "test checkout (add Razorpay keys to enable real payments)"}`);
  console.log(`Email: ${mailer.isConfigured() ? "SMTP enabled" : "SMTP not configured — emails are printed here"}`);
  if (mailer.isConfigured()) console.log(`Student email verification: ${config.requireEmailVerification ? "on (link or 6-digit code)" : "off"}`);
  sendOverdueReminders().catch((error) => console.error("Overdue check failed:", error.message));
  setInterval(() => sendOverdueReminders().catch((error) => console.error("Overdue check failed:", error.message)), 10 * 60 * 1000).unref();
  app.listen(config.port, config.host, () => {
    console.log(`Exam Revaluation System is running at http://${config.host}:${config.port}`);
  });
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error("Server startup failed:", error.message);
    if (/ECONNREFUSED|Server selection timed out/i.test(error.message)) {
      console.error("MongoDB is not reachable at MONGODB_URI. Start MongoDB (or use your Atlas URI in .env) and try again.");
    }
    process.exitCode = 1;
  });
}

module.exports = { app, startServer, sendOverdueReminders };
