const nodemailer = require("nodemailer");

// Email is sent through any SMTP service (Gmail app password, Brevo, Hostinger mail …).
// If SMTP is not configured, messages are printed in the server console instead,
// so the full workflow can still be demonstrated offline.
const smtpHost = process.env.SMTP_HOST;
const from = process.env.MAIL_FROM || process.env.SMTP_USER || "Exam Revaluation System <no-reply@ers.local>";

const transporter = smtpHost
  ? nodemailer.createTransport({
    host: smtpHost,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined
  })
  : null;

const outbox = []; // last few messages, used by the automated tests

function isConfigured() {
  return Boolean(transporter);
}

async function sendMail(to, subject, text) {
  if (!to) return;
  const message = { from, to, subject, text };
  outbox.push(message);
  if (outbox.length > 50) outbox.shift();

  if (!transporter) {
    if (process.env.NODE_ENV !== "test") console.log(`\n[email — SMTP not configured, printed instead]\nTo: ${to}\nSubject: ${subject}\n${text}\n`);
    return;
  }
  try {
    await transporter.sendMail(message);
  } catch (error) {
    console.error(`Email to ${to} failed:`, error.message);
  }
}

module.exports = { sendMail, isConfigured, outbox };
