// Central settings read from .env (with safe defaults for local development).
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "127.0.0.1";

function numberSetting(name, fallback, min, max) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

const config = {
  port,
  host,
  isProduction: process.env.NODE_ENV === "production",
  appUrl: (process.env.APP_URL || `http://${host}:${port}`).replace(/\/$/, ""),
  feePerPaper: numberSetting("FEE_PER_PAPER", 350, 1, 100000),
  reviewTargetHours: numberSetting("REVIEW_TARGET_HOURS", 48, 1, 720),
  // A change of this many marks or more needs a second examiner (moderation).
  moderationThreshold: numberSetting("MODERATION_THRESHOLD", 10, 1, 100),
  // College / university name shown in emails to students
  collegeName: process.env.COLLEGE_NAME || "Maharshi Dayanand College of Arts, Science and Commerce",
  maxFileBytes: 5 * 1024 * 1024,
  // Set REQUIRE_EMAIL_VERIFICATION=false in .env to let students apply without verifying their email.
  requireEmailVerification: process.env.REQUIRE_EMAIL_VERIFICATION !== "false",
  verifyCodeMinutes: 30,
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID || "",
    keySecret: process.env.RAZORPAY_KEY_SECRET || ""
  }
};

config.paymentProvider = config.razorpay.keyId && config.razorpay.keySecret ? "razorpay" : "demo";

module.exports = config;
