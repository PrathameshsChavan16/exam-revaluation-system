const crypto = require("node:crypto");
const config = require("./config");

// Razorpay integration (https://razorpay.com/docs/payments/server-integration/nodejs/).
// Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to .env (test keys are free) to accept
// real UPI / card / net-banking payments. Without keys the portal uses a test checkout.

async function createRazorpayOrder(amountRupees, receipt, notes) {
  const auth = Buffer.from(`${config.razorpay.keyId}:${config.razorpay.keySecret}`).toString("base64");
  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: JSON.stringify({ amount: Math.round(amountRupees * 100), currency: "INR", receipt: receipt.slice(0, 40), notes })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.id) {
    const reason = body && body.error && body.error.description ? body.error.description : `HTTP ${response.status}`;
    throw new Error(`Razorpay order could not be created: ${reason}`);
  }
  return body;
}

// Razorpay signs "order_id|payment_id" with the key secret (HMAC-SHA256).
function isValidRazorpaySignature(orderId, paymentId, signature, secret = config.razorpay.keySecret) {
  if (![orderId, paymentId, signature].every((value) => typeof value === "string" && value.length < 200)) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { createRazorpayOrder, isValidRazorpaySignature };
