document.addEventListener("DOMContentLoaded", async () => {
  const reference = new URLSearchParams(window.location.search).get("ref") || "";
  const status = document.getElementById("applicationTransferStatus");
  const payButton = document.getElementById("payButton");
  const message = document.getElementById("codeMessage");
  const workflow = window.ERSWorkflow;
  let request = null;
  let config = null;

  const rupees = (amount) => `₹${Number(amount).toFixed(2)}`;
  const papers = (count) => `${count} ${count === 1 ? "paper" : "papers"}`;

  function appendDetails(list, entries) {
    list.replaceChildren();
    entries.forEach(([label, value]) => {
      const wrapper = document.createElement("div");
      const term = document.createElement("dt");
      const description = document.createElement("dd");
      term.textContent = label;
      description.textContent = value;
      wrapper.append(term, description);
      list.appendChild(wrapper);
    });
  }

  function applicationDetails() {
    const a = request.application;
    return [
      ["Application reference", a.applicationReference],
      ["Submitted", a.submittedAt],
      ["Student name", a.studentName],
      ["Student ID / roll number", a.rollNumber],
      ["Email", a.email],
      ["Mobile", a.phone],
      ["Course and semester", `${a.course} · ${a.semester}`],
      ["Examination session", a.examSession],
      ["Subject", a.subject],
      ["Paper code", a.paperCode],
      ["Number of papers", String(a.paperCount)],
      ["Reason for revaluation", a.reason],
      ["Uploaded documents", (request.files || []).map((file) => `${workflow.docLabels[file.docType]}: ${file.fileName}`).join(", ") || "None"]
    ];
  }

  function showReceipt() {
    const a = request.application;
    const isTest = request.payment.provider === "demo";
    document.getElementById("checkoutCard").hidden = true;
    document.getElementById("paymentReceipt").hidden = false;
    document.getElementById("receiptStamp").textContent = isTest ? "TEST-MODE RECEIPT" : "PAYMENT RECEIPT";
    document.getElementById("receiptMessage").textContent = isTest
      ? "Test-mode payment recorded (no money was charged). The application is with the exam cell."
      : "Your fee has been received and the application is with the exam cell.";
    document.getElementById("receiptStatus").textContent = request.payment.status === "refund_pending" ? "Refund pending" : (isTest ? "Paid (test mode)" : "Paid");
    document.getElementById("receiptProvider").textContent = isTest ? "Test checkout" : "Razorpay";
    document.getElementById("receiptPaperCount").textContent = papers(a.paperCount);
    document.getElementById("receiptTotal").textContent = rupees(a.amount);
    document.getElementById("transactionId").textContent = request.transaction ? request.transaction.transactionId : "—";
    document.getElementById("transactionTime").textContent = request.transaction ? request.transaction.transactionTime : "—";
    appendDetails(document.getElementById("receiptApplicationDetails"), applicationDetails());
  }

  function paid(updated) {
    request = updated;
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage({
        type: "ERS_PAYMENT_COMPLETE",
        reference: request.application.applicationReference,
        transactionId: request.transaction.transactionId
      }, window.location.origin);
    }
    document.getElementById("paymentSuccessDialog").showModal();
  }

  try {
    [config, request] = await Promise.all([workflow.getConfig(), workflow.myRequest(reference)]);
  } catch (error) {
    status.textContent = error.status === 401
      ? "Please sign in as a student first, then open this page again from your application."
      : (error.message || "The application could not be loaded.");
    payButton.textContent = "Application required";
    return;
  }

  const a = request.application;
  document.getElementById("paymentMethod").textContent = a.paymentMode;
  document.getElementById("paperCount").textContent = papers(a.paperCount);
  document.getElementById("feePerPaper").textContent = rupees(a.amount / a.paperCount);
  document.getElementById("totalAmount").textContent = rupees(a.amount);
  appendDetails(document.getElementById("checkoutApplicationDetails"), applicationDetails());
  document.getElementById("checkoutApplicationDetails").hidden = false;

  if (request.status !== "payment_pending") {
    if (request.transaction) {
      showReceipt();
    } else {
      status.textContent = `This application is ${workflow.statusLabels[request.status].toLowerCase()} and does not need payment.`;
      payButton.textContent = "No payment needed";
    }
    return;
  }

  const testMode = config.paymentProvider !== "razorpay";
  status.textContent = "Your application and documents are saved. Pay the fee to send it to the exam cell.";
  const notice = document.getElementById("modeNotice");
  notice.hidden = false;
  if (testMode) {
    document.getElementById("modeChip").textContent = "TEST MODE";
    notice.innerHTML = "<strong>Test mode.</strong> Online payment keys are not configured on this server, so no money is charged. Add Razorpay keys in .env to accept real UPI, card and net-banking payments.";
  } else {
    notice.innerHTML = "<strong>Secure payment by Razorpay.</strong> Pay with UPI, card, net banking or wallet. Do not close this tab until the receipt appears.";
  }

  payButton.disabled = false;
  payButton.textContent = testMode ? `Pay ${rupees(a.amount)} (test mode)` : `Pay ${rupees(a.amount)} securely`;

  payButton.addEventListener("click", async () => {
    message.textContent = "";
    if (testMode) {
      document.getElementById("verificationPanel").hidden = false;
      document.getElementById("demoCode").focus();
      return;
    }
    payButton.disabled = true;
    try {
      await loadRazorpay();
      const order = await workflow.createOrder(reference);
      const checkout = new window.Razorpay({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amount,
        currency: order.currency,
        name: "Exam Revaluation System",
        description: `Revaluation fee · ${reference}`,
        prefill: { name: order.name, email: order.email, contact: order.contact },
        theme: { color: "#8b5cf6" },
        handler: async (response) => {
          message.textContent = "Verifying the payment…";
          try {
            paid(await workflow.verifyPayment(reference, response));
            message.textContent = "";
          } catch (error) {
            message.textContent = error.message;
          }
        },
        modal: { ondismiss: () => { payButton.disabled = false; } }
      });
      checkout.on("payment.failed", (response) => {
        message.textContent = `Payment failed: ${response.error && response.error.description ? response.error.description : "please try again"}.`;
        payButton.disabled = false;
      });
      checkout.open();
    } catch (error) {
      message.textContent = error.message || "The payment could not be started.";
      payButton.disabled = false;
    }
  });

  document.getElementById("verifyCode").addEventListener("click", async () => {
    const button = document.getElementById("verifyCode");
    button.disabled = true;
    message.textContent = "Confirming payment…";
    try {
      paid(await workflow.payDemo(reference, document.getElementById("demoCode").value.trim()));
      message.textContent = "";
    } catch (error) {
      message.textContent = error.message;
      button.disabled = false;
    }
  });

  function loadRazorpay() {
    if (window.Razorpay) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = resolve;
      script.onerror = () => reject(new Error("Could not load the Razorpay checkout. Check your internet connection."));
      document.head.appendChild(script);
    });
  }

  document.getElementById("viewReceipt").addEventListener("click", () => {
    document.getElementById("paymentSuccessDialog").close();
    showReceipt();
    window.scrollTo(0, 0);
  });

  document.getElementById("printReceipt").addEventListener("click", () => window.print());

  document.getElementById("downloadReceipt").addEventListener("click", () => {
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
    const rows = [
      ...applicationDetails(),
      ["Payment status", document.getElementById("receiptStatus").textContent],
      ["Payment provider", document.getElementById("receiptProvider").textContent],
      ["Amount", rupees(request.application.amount)],
      ["Transaction reference", request.transaction ? request.transaction.transactionId : "—"],
      ["Transaction time", request.transaction ? request.transaction.transactionTime : "—"]
    ];
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Revaluation receipt ${escapeHtml(reference)}</title>
<style>body{max-width:850px;margin:32px auto;padding:0 20px;color:#20242c;font:15px/1.6 Arial,sans-serif}
table{width:100%;border-collapse:collapse;margin-top:20px}th,td{text-align:left;vertical-align:top;padding:9px;border:1px solid #ccc}
th{width:32%;background:#f3f3f3}</style></head><body><h1>Exam Revaluation System — fee receipt</h1>
<table><tbody>${rows.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join("")}</tbody></table></body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${reference}-receipt.html`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
});
