document.addEventListener("DOMContentLoaded", () => {
  const token = new URLSearchParams(window.location.search).get("token") || "";
  const form = document.getElementById("resetForm");
  const message = document.getElementById("resetMessage");
  if (!/^[a-f0-9]{64}$/.test(token)) {
    message.textContent = "This reset link is invalid. Request a new one from the sign-in page.";
    form.querySelector("button").disabled = true;
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = document.getElementById("newPassword").value;
    if (password !== document.getElementById("confirmNewPassword").value) {
      message.textContent = "The passwords do not match.";
      return;
    }
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      const result = await window.ERSAuth.resetPassword(token, password);
      message.textContent = result.message;
      form.querySelectorAll("input").forEach((input) => { input.disabled = true; });
      window.setTimeout(() => { window.location.href = "login.html"; }, 2500);
    } catch (error) {
      message.textContent = error.message;
      button.disabled = false;
    }
  });
});
