document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("staffLoginForm");
    const message = document.getElementById("loginMessage");
    const emailInput = document.getElementById("staffEmail");
    const passwordInput = document.getElementById("staffPassword");
    let activeRole = "admin";

    function updateCredentials() {
        emailInput.value = "";
        passwordInput.value = "";
        message.textContent = "";
    }

    document.querySelectorAll(".role-button").forEach((button) => {
        button.addEventListener("click", () => {
            activeRole = button.dataset.role;
            document.querySelectorAll(".role-button").forEach((option) => {
                const selected = option === button;
                option.classList.toggle("active", selected);
                option.setAttribute("aria-pressed", String(selected));
            });
            updateCredentials();
        });
    });

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const email = emailInput.value.trim().toLowerCase();
        const password = passwordInput.value;
        const submitButton = form.querySelector('[type="submit"]');
        submitButton.disabled = true;
        message.textContent = "";
        try {
            const session = await window.ERSWorkflow.staffLogin(activeRole, email, password);
            window.location.href = session.role === "admin" ? "admin-dashboard.html" : "staff-panel.html";
        } catch (error) {
            message.textContent = error instanceof Error
                ? error.message
                : "Sign-in could not be completed. Please try again.";
        } finally {
            submitButton.disabled = false;
        }
    });

    updateCredentials();
});
