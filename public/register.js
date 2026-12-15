const registrationForm = document.getElementById("registrationForm");
const registrationMessage = document.getElementById("registrationMessage");
const registrationSubmit = registrationForm.querySelector('[type="submit"]');
const registrationSubmitLabel = registrationSubmit.firstChild;
const passwordInput = document.getElementById("registerPassword");
const confirmPasswordInput = document.getElementById("confirmPassword");
const registrationParams = new URLSearchParams(window.location.search);
const applicationRequested = registrationParams.get("next") === "apply";

if (window.ERSAuth.isDemoMode()) {
    document.getElementById("authModeNotice").textContent =
        "DEMO REGISTRATION: accounts are stored only in this browser. Passwords are salted and hashed locally. Use dummy details only.";
} else {
    document.getElementById("authModeNotice").textContent =
        "Your account is stored securely on the college server. Use your real roll number — applications are checked against it. A verification link will be emailed to you.";
}
document.getElementById("authModeNotice").hidden = false;

const signInUrl = new URL("login.html", window.location.href);
if (window.ERSAuth.isDemoMode()) {
    signInUrl.searchParams.set("demo", "1");
}
if (applicationRequested) {
    signInUrl.searchParams.set("next", "apply");
}
document.getElementById("signInLink").href = signInUrl.href;

document.querySelectorAll(".register-password-toggle").forEach(function (button) {
    button.addEventListener("click", function () {
        const input = document.getElementById(button.dataset.target);
        const isVisible = input.type === "text";

        input.type = isVisible ? "password" : "text";
        button.textContent = isVisible ? "Show" : "Hide";
        button.setAttribute("aria-label", (isVisible ? "Show" : "Hide") + " password");
    });
});

registrationForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    registrationMessage.className = "registration-message";
    registrationMessage.textContent = "";

    const fullName = document.getElementById("fullName").value.trim();
    const studentId = document.getElementById("studentId").value.trim();
    const email = document.getElementById("registerEmail").value.trim();
    const mobile = document.getElementById("mobile").value.trim();
    const course = document.getElementById("course").value;
    const semester = document.getElementById("semester").value;

    if (!fullName || !studentId || !email || !mobile || !course || !semester) {
        showMessage("Please complete all required fields.", "error");
        return;
    }

    if (passwordInput.value !== confirmPasswordInput.value) {
        showMessage("Passwords do not match. Please try again.", "error");
        confirmPasswordInput.focus();
        return;
    }

    registrationSubmit.disabled = true;
    registrationSubmit.setAttribute("aria-busy", "true");
    registrationSubmitLabel.textContent = "Creating account... ";

    try {
        await window.ERSAuth.registerStudent({
            fullName: fullName,
            studentId: studentId,
            email: email,
            mobile: mobile,
            course: course,
            semester: semester,
            password: passwordInput.value
        });

        const loginUrl = new URL("login.html", window.location.href);
        loginUrl.searchParams.set("registered", "1");
        loginUrl.searchParams.set("email", email);
        if (window.ERSAuth.isDemoMode()) {
            loginUrl.searchParams.set("demo", "1");
        }
        if (applicationRequested) {
            loginUrl.searchParams.set("next", "apply");
        }
        window.location.href = loginUrl.href;
    } catch (error) {
        showMessage(
            error instanceof Error
                ? error.message
                : "The account could not be created. Please try again.",
            "error"
        );
        registrationSubmit.disabled = false;
        registrationSubmit.removeAttribute("aria-busy");
        registrationSubmitLabel.textContent = "Create Student Account ";
    }
});

function showMessage(text, type) {
    registrationMessage.textContent = text;
    registrationMessage.className = "registration-message " + type;
}
