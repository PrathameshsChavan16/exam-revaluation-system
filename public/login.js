// ==============================
// EXAM REVALUATION SYSTEM
// LOGIN PAGE JAVASCRIPT
// ==============================

const passwordInput =
    document.getElementById("password");

const togglePasswordButton =
    document.getElementById("togglePassword");

const loginForm = document.getElementById("loginForm");

const message = document.getElementById("message");
const loginButton = document.getElementById("loginButton");
const logoutButton = document.getElementById("logoutButton");
const continueApplication = document.getElementById("continueApplication");

const registrationParams = new URLSearchParams(window.location.search);
const registeredEmail = registrationParams.get("email");
const applicationRequested = registrationParams.get("next") === "apply";

if (window.ERSAuth.isDemoMode()) {
    const modeNotice = document.getElementById("authModeNotice");
    modeNotice.textContent =
        "DEMO SIGN-IN: accounts stay in this browser only. Do not use real personal details or passwords.";
    modeNotice.hidden = false;
}

if (registrationParams.get("registered") === "1" && registeredEmail) {
    document.getElementById("email").value = registeredEmail;
    message.textContent = "Your account was created. Sign in with the password you registered.";
}

// After sign-in the student goes to their dashboard (or straight to the form if they came to apply).
function openDashboard(student) {
    if (applicationRequested && !student.verificationRequired) {
        window.location.href = "apply.html";
        return;
    }
    const target = new URL("student-dashboard.html", window.location.href);
    if (registrationParams.get("verified")) target.searchParams.set("verified", registrationParams.get("verified"));
    if (registrationParams.get("ref")) target.searchParams.set("ref", registrationParams.get("ref"));
    window.location.href = target.href;
}

function showSignedIn(student) {
    message.textContent = "Signed in as " + student.fullName + ".";
    logoutButton.hidden = false;
    continueApplication.hidden = false;
    document.getElementById("verifyBanner").hidden = !student.verificationRequired;
    if (applicationRequested && !student.verificationRequired) {
        window.location.href = "apply.html";
        return;
    }
    showMyApplications();
}

// Track application: the student's requests saved in the database.
async function showMyApplications() {
    const section = document.getElementById("myApplications");
    const list = document.getElementById("myApplicationList");
    const labels = window.ERSWorkflow.statusLabels;
    try {
        const requests = await window.ERSAuth.getMyRequests();
        list.replaceChildren();
        if (requests.length === 0) {
            const empty = document.createElement("li");
            empty.textContent = "You have not submitted any revaluation applications yet.";
            list.appendChild(empty);
        }
        requests.forEach(function (request) {
            const a = request.application;
            const item = document.createElement("li");
            const title = document.createElement("strong");
            title.textContent = a.subject + " · " + a.applicationReference;
            const status = document.createElement("span");
            let text = labels[request.status] || request.status;
            if (request.status === "completed" && request.result) {
                text += " — marks " + request.result.previousMarks + " → " + request.result.revisedMarks;
            }
            if (["rejected", "withdrawn"].includes(request.status) && request.remarks) {
                text += " — " + request.remarks;
            }
            if (request.payment && request.payment.status === "refund_pending") {
                text += " (fee refund pending)";
            }
            status.textContent = text;
            item.append(title, status);

            const actions = document.createElement("div");
            actions.className = "my-application-actions";
            if (request.status === "payment_pending") {
                const pay = document.createElement("a");
                pay.href = "payment.html?ref=" + encodeURIComponent(a.applicationReference);
                pay.textContent = "Pay now";
                actions.appendChild(pay);
            } else if (request.transaction) {
                const receipt = document.createElement("a");
                receipt.href = "payment.html?ref=" + encodeURIComponent(a.applicationReference);
                receipt.textContent = "Receipt";
                actions.appendChild(receipt);
            }
            if (["payment_pending", "pending_review"].includes(request.status)) {
                const withdraw = document.createElement("button");
                withdraw.type = "button";
                withdraw.textContent = "Withdraw";
                withdraw.addEventListener("click", async function () {
                    if (!window.confirm("Withdraw application " + a.applicationReference + "? This cannot be undone.")) return;
                    withdraw.disabled = true;
                    try {
                        await window.ERSWorkflow.withdraw(a.applicationReference);
                        showMyApplications();
                    } catch (error) {
                        message.textContent = error.message;
                        withdraw.disabled = false;
                    }
                });
                actions.appendChild(withdraw);
            }
            if (actions.childElementCount) item.appendChild(actions);
            list.appendChild(item);
        });
        section.hidden = window.ERSAuth.isDemoMode();
    } catch (error) {
        section.hidden = true;
    }
}

const verifyMessage = document.getElementById("verifyMessage");
const emailCodeInput = document.getElementById("emailCode");

document.getElementById("resendVerification").addEventListener("click", async function (event) {
    event.target.disabled = true;
    try {
        const result = await window.ERSAuth.resendVerification();
        verifyMessage.textContent = result.message;
        emailCodeInput.value = "";
        emailCodeInput.focus();
    } catch (error) {
        verifyMessage.textContent = error.message;
    } finally {
        event.target.disabled = false;
    }
});

async function submitEmailCode() {
    const code = emailCodeInput.value.trim();
    if (!/^\d{6}$/.test(code)) {
        verifyMessage.textContent = "Enter the 6-digit code from the email.";
        return;
    }
    const button = document.getElementById("verifyEmailCode");
    button.disabled = true;
    try {
        const result = await window.ERSAuth.verifyEmailCode(code);
        verifyMessage.textContent = "";
        showSignedIn(result.student);
        message.textContent = result.message;
    } catch (error) {
        verifyMessage.textContent = error.message;
    } finally {
        button.disabled = false;
    }
}

document.getElementById("verifyEmailCode").addEventListener("click", submitEmailCode);
emailCodeInput.addEventListener("input", function () {
    emailCodeInput.value = emailCodeInput.value.replace(/\D/g, "").slice(0, 6);
});
emailCodeInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
        event.preventDefault();
        submitEmailCode();
    }
});

const verifiedParam = registrationParams.get("verified");
if (verifiedParam === "1") message.textContent = "Your email address is verified. Sign in to continue.";
if (verifiedParam === "0") message.textContent = "That verification link is invalid or was already used. Sign in and enter the 6-digit code from the newest email instead.";

window.ERSAuth.getCurrentStudent().then(function (student) {
    if (student) {
        openDashboard(student);
    }
}).catch(function (error) {
    message.textContent = error instanceof Error
        ? error.message
        : "Could not check your sign-in status.";
});

logoutButton.addEventListener("click", async function () {
    logoutButton.disabled = true;
    try {
        await window.ERSAuth.logout();
        logoutButton.hidden = true;
        continueApplication.hidden = true;
        document.getElementById("myApplications").hidden = true;
        message.textContent = "You have signed out.";
        passwordInput.value = "";
    } catch (error) {
        message.textContent = error instanceof Error
            ? error.message
            : "Could not sign you out. Please try again.";
    } finally {
        logoutButton.disabled = false;
    }
});

// ==============================
// SHOW / HIDE PASSWORD
// ==============================

togglePasswordButton.addEventListener("click", function () {

    if (passwordInput.type === "password") {

        passwordInput.type = "text";
        togglePasswordButton.setAttribute("aria-label", "Hide password");
        togglePasswordButton.setAttribute("aria-pressed", "true");

    } else {

        passwordInput.type = "password";
        togglePasswordButton.setAttribute("aria-label", "Show password");
        togglePasswordButton.setAttribute("aria-pressed", "false");

    }

});


// ==============================
// LOGIN FORM
// ==============================

loginForm.addEventListener("submit", async function (event) {

    // Prevent page refresh
    event.preventDefault();

    const email =
        document.getElementById("email").value.trim();

    const password = passwordInput.value;

    // Check empty fields
    if (!email || !password) {

        message.textContent =
            "Please enter your email and password.";

        return;
    }


    loginButton.disabled = true;
    try {
        const student = await window.ERSAuth.authenticateStudent(email, password);
        message.textContent = "Signed in as " + student.fullName + ". Opening your dashboard…";
        openDashboard(student);
    } catch (error) {
        message.textContent = error instanceof Error
            ? error.message
            : "Sign-in could not be completed. Please try again.";
    } finally {
        loginButton.disabled = false;
    }

});


// ==============================
// FORGOT PASSWORD
// ==============================

document
    .getElementById("forgotPassword")
    .addEventListener("click", function () {

        const email = document.getElementById("email").value.trim();
        if (!email) {
            message.textContent = "Enter your email address above, then click \"Forgot password?\" again.";
            document.getElementById("email").focus();
            return;
        }
        window.ERSAuth.forgotPassword(email).then(function (result) {
            message.textContent = result.message + " The link is valid for 30 minutes.";
        }).catch(function (error) {
            message.textContent = error.message;
        });

    });


// ==============================
// REGISTRATION BUTTONS
// ==============================

function openRegistration() {
    const registrationUrl = new URL("register.html", window.location.href);
    if (window.ERSAuth.isDemoMode()) {
        registrationUrl.searchParams.set("demo", "1");
    }
    if (applicationRequested) {
        registrationUrl.searchParams.set("next", "apply");
    }
    window.location.href = registrationUrl.href;
}

document
    .getElementById("topRegister")
    .addEventListener("click", openRegistration);
