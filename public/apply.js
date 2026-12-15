document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("applicationForm");
  const fileInputs = Array.from(form.querySelectorAll('input[type="file"]'));
  const fileMessage = document.getElementById("fileMessage");
  const fileList = document.getElementById("fileList");
  const submissionMessage = document.getElementById("submissionMessage");
  const lockedMessage = document.getElementById("applicationLockedMessage");
  const paymentStatus = document.getElementById("paymentStatus");
  const paperCount = document.getElementById("paperCount");
  const maxFileSize = 5 * 1024 * 1024;
  const controls = () => Array.from(form.querySelectorAll("input, select, textarea, button"));
  let pricePerPaper = 350;
  let submittedReference = null;
  let paymentWindow = null;

  function formatAmount(amount) {
    return `₹${amount.toFixed(2)}`;
  }

  function updateFeeSummary() {
    const count = Number(paperCount.value);
    document.getElementById("feePaperCount").textContent = `${count} ${count === 1 ? "paper" : "papers"}`;
    document.getElementById("feeTotal").textContent = formatAmount(count * pricePerPaper);
    document.querySelectorAll(".fee-per-paper").forEach((element) => { element.textContent = String(pricePerPaper); });
  }

  paperCount.addEventListener("change", updateFeeSummary);
  updateFeeSummary();

  window.ERSWorkflow.getConfig().then((config) => {
    pricePerPaper = config.feePerPaper;
    updateFeeSummary();
    if (config.paymentProvider === "demo") {
      paymentStatus.textContent = "Online payment keys are not set on this server, so checkout runs in test mode (code 123456).";
    }
  }).catch(() => {});

  // Only signed-in students can apply; identity fields come from the account.
  controls().forEach((control) => { control.disabled = true; });
  window.ERSAuth.getCurrentStudent().then((student) => {
    if (!student) {
      window.location.replace("login.html?next=apply");
      return;
    }
    controls().forEach((control) => { control.disabled = false; });
    const locked = { studentName: student.fullName, rollNumber: student.studentId, email: student.email };
    Object.entries(locked).forEach(([id, value]) => {
      const input = document.getElementById(id);
      input.value = value;
      input.readOnly = true;
      input.title = "Taken from your account";
    });
    const phone = document.getElementById("phone");
    if (!phone.value) phone.value = student.mobile;
    const semester = document.getElementById("semester");
    if (!semester.value && student.semester) semester.value = `Semester ${student.semester}`;
    document.getElementById("signedInAs").textContent = `Signed in as ${student.fullName} (${student.email}).`;
    if (student.verificationRequired) {
      submissionMessage.textContent = "Verify your email address before applying. Go to the sign-in page and enter the 6-digit code from the email.";
    }
  }).catch((error) => {
    submissionMessage.textContent = error instanceof Error ? error.message : "Could not check your sign-in status.";
  });

  async function validateFiles() {
    fileMessage.textContent = "";
    fileList.replaceChildren();
    for (const input of fileInputs) {
      const file = input.files && input.files[0];
      if (!file) continue;
      if (!/\.pdf$/i.test(file.name)) {
        fileMessage.textContent = `${file.name} is not a PDF file. Choose a PDF.`;
        input.value = "";
        return false;
      }
      if (file.size > maxFileSize) {
        fileMessage.textContent = `${file.name} is larger than 5 MB. Choose a smaller PDF.`;
        input.value = "";
        return false;
      }
      try {
        const header = await file.slice(0, 5).text();
        if (!header.startsWith("%PDF-")) {
          fileMessage.textContent = `${file.name} does not appear to be a valid PDF file.`;
          input.value = "";
          return false;
        }
      } catch (error) {
        fileMessage.textContent = `Could not read ${file.name}. Please choose the PDF again.`;
        return false;
      }
      const item = document.createElement("li");
      item.textContent = `${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB)`;
      fileList.appendChild(item);
    }
    return true;
  }

  fileInputs.forEach((input) => input.addEventListener("change", validateFiles));

  function buildFormData() {
    const values = new FormData(form);
    const count = Number(values.get("paperCount"));
    const application = {
      studentName: values.get("studentName"),
      rollNumber: values.get("rollNumber"),
      email: values.get("email"),
      phone: values.get("phone"),
      course: values.get("course"),
      semester: values.get("semester"),
      examSession: values.get("examSession"),
      subject: values.get("subject"),
      paperCode: values.get("paperCode") || "",
      paperCount: count,
      reason: values.get("reason"),
      paymentMode: values.get("paymentMode"),
      amount: count * pricePerPaper
    };
    const data = new FormData();
    data.append("application", JSON.stringify(application));
    fileInputs.forEach((input) => {
      if (input.files && input.files[0]) data.append(input.name, input.files[0]);
    });
    return data;
  }

  function lockApplication(reference) {
    form.classList.remove("is-checking");
    form.classList.add("is-locked");
    controls().forEach((control) => { control.disabled = true; });
    lockedMessage.hidden = false;
    lockedMessage.replaceChildren();
    lockedMessage.append(`Application ${reference} is saved and locked. Complete the payment in the checkout tab. `);
    const link = document.createElement("a");
    link.href = `payment.html?ref=${encodeURIComponent(reference)}`;
    link.target = "_blank";
    link.rel = "opener";
    link.textContent = "Open checkout again";
    lockedMessage.appendChild(link);
  }

  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin || event.source !== paymentWindow) return;
    if (event.data && event.data.type === "ERS_PAYMENT_COMPLETE" && event.data.reference === submittedReference) {
      paymentStatus.textContent = `Payment complete — transaction ${event.data.transactionId}. Your application is now with the exam cell.`;
      paymentStatus.classList.add("is-complete");
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (form.classList.contains("is-locked") || !form.reportValidity()) return;

    const checkoutWindow = window.open("about:blank", "_blank");
    form.classList.add("is-checking");
    submissionMessage.textContent = "Uploading your documents and saving the application…";
    const filesValid = await validateFiles();
    const formData = filesValid ? buildFormData() : null;
    controls().forEach((control) => { control.disabled = true; });

    const restore = (text) => {
      if (checkoutWindow) checkoutWindow.close();
      controls().forEach((control) => { control.disabled = false; });
      ["studentName", "rollNumber", "email"].forEach((id) => { document.getElementById(id).readOnly = true; });
      form.classList.remove("is-checking");
      submissionMessage.textContent = text;
    };

    if (!filesValid) {
      restore("Please fix the document issue before submitting.");
      return;
    }

    try {
      const request = await window.ERSWorkflow.submitApplication(formData);
      submittedReference = request.application.applicationReference;
      const checkoutUrl = `payment.html?ref=${encodeURIComponent(submittedReference)}`;
      if (checkoutWindow) {
        paymentWindow = checkoutWindow;
        checkoutWindow.location.replace(checkoutUrl);
      }
      lockApplication(submittedReference);
      submissionMessage.textContent = checkoutWindow
        ? "Application saved. The payment page is open in a new tab."
        : "Application saved. Pop-ups are blocked — use the link below to open checkout.";
      paymentStatus.textContent = "Waiting for payment…";
    } catch (error) {
      if (error.status === 409 && error.body && error.body.reference) {
        restore(`${error.message} Open the sign-in page to track or pay for it.`);
        return;
      }
      restore(error instanceof Error ? error.message : "The application could not be submitted. Please try again.");
    }
  });
});
