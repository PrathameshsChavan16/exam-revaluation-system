// ==============================
// EXAM REVALUATION SYSTEM
// STUDENT DASHBOARD
// Profile, email verification and tracking of the student's applications.
// ==============================

const labels = window.ERSWorkflow.statusLabels;
const pageMessage = document.getElementById("pageMessage");
const rows = document.getElementById("applicationRows");
const detailPanel = document.getElementById("detailPanel");

let currentStudent = null;
let applications = [];
let selectedReference = null;

function formatDate(value) {
    if (!value) return "—";
    return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function rupees(amount) {
    return "₹" + Number(amount || 0).toLocaleString("en-IN");
}

function showMessage(text) {
    pageMessage.textContent = text;
    pageMessage.hidden = !text;
}

function statusClass(status) {
    return {
        payment_pending: "status-pending",
        pending_review: "status-pending",
        in_review: "status-review",
        awaiting_moderation: "status-moderation",
        completed: "status-completed",
        rejected: "status-rejected",
        withdrawn: "status-withdrawn"
    }[status] || "status-pending";
}

function badge(status) {
    const span = document.createElement("span");
    span.className = "status-badge " + statusClass(status);
    span.textContent = labels[status] || status;
    return span;
}

function detailItem(label, value) {
    const item = document.createElement("div");
    item.className = "detail-item";
    const name = document.createElement("span");
    name.textContent = label;
    const text = document.createElement("strong");
    text.textContent = value === undefined || value === null || value === "" ? "—" : String(value);
    item.append(name, text);
    return item;
}

// ---------- profile ----------

// Shows the uploaded photo, or the first letter of the name when there is no photo.
function fillAvatar(element, student) {
    element.replaceChildren();
    if (student.photoUrl) {
        const img = document.createElement("img");
        img.src = student.photoUrl;
        img.alt = "";
        element.appendChild(img);
    } else {
        element.textContent = student.fullName.trim().charAt(0).toUpperCase();
    }
}

function showProfile(student) {
    currentStudent = student;
    document.getElementById("welcomeTitle").textContent = "Welcome, " + student.fullName.split(" ")[0];
    fillAvatar(document.getElementById("avatar"), student);
    fillAvatar(document.getElementById("headerAvatar"), student);
    document.getElementById("removePhoto").hidden = !student.photoUrl;
    document.getElementById("studentChip").textContent = student.studentId;

    const verified = document.getElementById("verifiedBadge");
    if (student.verificationRequired) {
        verified.className = "status-badge status-pending";
        verified.textContent = "Email not verified";
    } else {
        verified.className = "status-badge status-completed";
        verified.textContent = student.emailVerified ? "Email verified" : "Active account";
    }

    document.getElementById("profileDetails").replaceChildren(
        detailItem("Full name", student.fullName),
        detailItem("Student ID / roll number", student.studentId),
        detailItem("Email", student.email),
        detailItem("Mobile", student.mobile),
        detailItem("Course", student.course),
        detailItem("Semester", student.semester ? "Semester " + student.semester : "")
    );

    document.getElementById("verifyEmail").textContent = student.email;
    document.getElementById("verifyCard").hidden = !student.verificationRequired;
    document.getElementById("newApplication").classList.toggle("is-disabled", Boolean(student.verificationRequired));
}

// ---------- applications ----------

function resultText(request) {
    if (request.status !== "completed" || !request.result) return null;
    return request.result.previousMarks + " → " + request.result.revisedMarks;
}

function resultClass(request) {
    const change = request.result.revisedMarks - request.result.previousMarks;
    if (change > 0) return "result-up";
    if (change < 0) return "result-down";
    return "result-same";
}

function renderStats() {
    const count = (statuses) => applications.filter((r) => statuses.includes(r.status)).length;
    document.getElementById("totalCount").textContent = applications.length;
    document.getElementById("unpaidCount").textContent = count(["payment_pending"]);
    document.getElementById("activeCount").textContent = count(["pending_review", "in_review", "awaiting_moderation"]);
    document.getElementById("completedCount").textContent = count(["completed"]);
}

function renderTable() {
    rows.replaceChildren();
    document.getElementById("applicationEmpty").hidden = applications.length > 0;

    applications.forEach((request) => {
        const a = request.application;
        const tr = document.createElement("tr");
        if (a.applicationReference === selectedReference) tr.className = "selected";

        const cells = [
            [a.applicationReference, "hide-sm"],
            [a.subject + (a.paperCode ? " (" + a.paperCode + ")" : ""), ""],
            [formatDate(request.createdAt), "hide-sm"],
            [rupees(a.amount), "hide-sm"]
        ];
        cells.forEach(([text, className]) => {
            const td = document.createElement("td");
            td.textContent = text;
            if (className) td.className = className;
            tr.appendChild(td);
        });
        // clicking anywhere on the row opens the details
        tr.addEventListener("click", (event) => {
            if (event.target.closest("a, button")) return;
            showDetails(a.applicationReference, true);
        });

        const statusCell = document.createElement("td");
        statusCell.appendChild(badge(request.status));
        tr.appendChild(statusCell);

        const resultCell = document.createElement("td");
        const result = resultText(request);
        if (result) {
            const strong = document.createElement("span");
            strong.className = resultClass(request);
            strong.textContent = result;
            resultCell.appendChild(strong);
        } else {
            resultCell.textContent = "—";
        }
        tr.appendChild(resultCell);

        const actionCell = document.createElement("td");
        const actions = document.createElement("div");
        actions.className = "row-actions";
        if (request.status === "payment_pending") {
            const pay = document.createElement("a");
            pay.className = "table-button";
            pay.href = "payment.html?ref=" + encodeURIComponent(a.applicationReference);
            pay.textContent = "Pay now";
            actions.appendChild(pay);
        }
        const view = document.createElement("button");
        view.type = "button";
        view.className = "table-button";
        view.textContent = "View";
        view.addEventListener("click", () => showDetails(a.applicationReference, true));
        actions.appendChild(view);
        actionCell.appendChild(actions);
        tr.appendChild(actionCell);

        rows.appendChild(tr);
    });
}

// Steps shown in the progress timeline.
function timelineSteps(request) {
    const paid = Boolean(request.transaction);
    const steps = [
        { title: "Applied", note: formatDate(request.createdAt), done: true },
        { title: "Fee paid", note: paid ? formatDate(request.transaction.transactionTime) : "Waiting for payment", done: paid },
        { title: "Approved by exam cell", note: request.assignedAt ? formatDate(request.assignedAt) : "Waiting for verification", done: Boolean(request.assignedAt) },
        { title: "Paper re-checked", note: request.firstResult || request.result ? "Examiner has re-checked" : (request.dueAt ? "Target " + formatDate(request.dueAt) : "Not started"), done: Boolean(request.firstResult || request.result) },
        { title: "Result declared", note: request.result ? formatDate(request.result.recordedAt) : "Pending", done: request.status === "completed" }
    ];

    if (request.status === "awaiting_moderation" || request.stage === "moderation") {
        const confirmed = request.status === "completed";
        steps.splice(4, 0, { title: "Second examiner", note: confirmed ? "Mark change confirmed" : "Large mark change is being confirmed", done: confirmed });
    }
    if (request.status === "rejected" || request.status === "withdrawn") {
        const at = steps.findIndex((step) => !step.done);
        const stopped = { title: labels[request.status], note: request.remarks || "", stopped: true };
        if (at === -1) steps.push(stopped);
        else steps.splice(at, steps.length - at, stopped);
    }
    return steps;
}

function renderTimeline(request) {
    const list = document.getElementById("timeline");
    list.replaceChildren();
    let currentMarked = false;
    timelineSteps(request).forEach((step) => {
        const li = document.createElement("li");
        if (step.stopped) li.className = "stopped";
        else if (step.done) li.className = "done";
        else if (!currentMarked) {
            li.className = "current";
            currentMarked = true;
        }
        const title = document.createElement("strong");
        title.textContent = step.title;
        const note = document.createElement("span");
        note.textContent = step.note;
        li.append(title, note);
        list.appendChild(li);
    });
}

function nextStepNote(request) {
    switch (request.status) {
        case "payment_pending": return "Your application is saved. Pay the fee to send it to the examination cell.";
        case "pending_review": return "Your fee is paid. The examination cell will verify your documents and assign an examiner.";
        case "in_review": return "An examiner is re-checking your answer paper. You will get an email when the result is ready.";
        case "awaiting_moderation": return "The change in marks is large, so a second examiner is confirming it before the result is final.";
        case "completed": return "Revaluation result declared: " + resultText(request) + " marks.";
        case "rejected": return "Your application was rejected: " + (request.remarks || "see the remark from the examination cell.") +
            (request.payment && request.payment.status === "refund_pending" ? " Your fee will be refunded." : "");
        case "withdrawn": return "You withdrew this application." + (request.payment && request.payment.status === "refund_pending" ? " Your fee will be refunded." : "");
        default: return "";
    }
}

function showDetails(reference, scroll) {
    const request = applications.find((r) => r.application.applicationReference === reference);
    if (!request) {
        detailPanel.hidden = true;
        selectedReference = null;
        return;
    }
    selectedReference = reference;
    renderTable();
    const a = request.application;

    document.getElementById("detailTitle").textContent = a.subject + " · " + a.applicationReference;
    const status = document.getElementById("detailStatus");
    status.className = "status-badge " + statusClass(request.status);
    status.textContent = labels[request.status] || request.status;

    renderTimeline(request);
    const note = document.getElementById("detailNote");
    note.textContent = nextStepNote(request);
    note.hidden = !note.textContent;

    const fields = [
        detailItem("Course / semester", a.course + " · " + a.semester),
        detailItem("Exam session", a.examSession),
        detailItem("Subject", a.subject),
        detailItem("Paper code", a.paperCode),
        detailItem("Number of papers", a.paperCount),
        detailItem("Fee", rupees(a.amount)),
        detailItem("Payment", request.transaction ? "Paid · " + request.transaction.transactionId : "Not paid"),
        detailItem("Reason", a.reason)
    ];
    if (request.result) {
        fields.push(detailItem("Original marks", request.result.previousMarks));
        fields.push(detailItem("Marks after revaluation", request.result.revisedMarks));
    }
    if (request.remarks) fields.push(detailItem("Remark from exam cell", request.remarks));
    document.getElementById("detailFields").replaceChildren(...fields);

    const docs = document.getElementById("detailDocuments");
    docs.replaceChildren();
    (request.files || []).forEach((file) => {
        const link = document.createElement("a");
        link.href = window.ERSWorkflow.documentUrl(file.fileId);
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = window.ERSWorkflow.docLabels[file.docType] || file.docType;
        docs.appendChild(link);
    });
    if (!docs.childElementCount) {
        const none = document.createElement("span");
        none.className = "muted";
        none.textContent = "No documents uploaded.";
        docs.appendChild(none);
    }

    const actions = document.getElementById("detailActions");
    actions.replaceChildren();
    if (request.status === "payment_pending" || request.transaction) {
        const pay = document.createElement("a");
        pay.className = "button";
        pay.href = "payment.html?ref=" + encodeURIComponent(a.applicationReference);
        pay.textContent = request.status === "payment_pending" ? "Pay fee now" : "View / download receipt";
        actions.appendChild(pay);
    }
    if (["payment_pending", "pending_review"].includes(request.status)) {
        const withdraw = document.createElement("button");
        withdraw.type = "button";
        withdraw.className = "logout-button";
        withdraw.textContent = "Withdraw application";
        withdraw.addEventListener("click", async () => {
            if (!window.confirm("Withdraw application " + a.applicationReference + "? This cannot be undone.")) return;
            withdraw.disabled = true;
            try {
                await window.ERSWorkflow.withdraw(a.applicationReference);
                showMessage("Application " + a.applicationReference + " was withdrawn.");
                await loadApplications();
            } catch (error) {
                showMessage(error.message);
                withdraw.disabled = false;
            }
        });
        actions.appendChild(withdraw);
    }

    detailPanel.hidden = false;
    if (scroll) detailPanel.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function loadApplications() {
    try {
        applications = await window.ERSAuth.getMyRequests();
        renderStats();
        renderTable();
        if (selectedReference) showDetails(selectedReference, false);
    } catch (error) {
        showMessage("Could not load your applications: " + error.message);
    }
}

// ---------- email verification ----------

const verifyMessage = document.getElementById("verifyMessage");
const emailCodeInput = document.getElementById("emailCode");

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
        showProfile(result.student);
        showMessage(result.message);
    } catch (error) {
        verifyMessage.textContent = error.message;
    } finally {
        button.disabled = false;
    }
}

document.getElementById("verifyEmailCode").addEventListener("click", submitEmailCode);
emailCodeInput.addEventListener("input", () => {
    emailCodeInput.value = emailCodeInput.value.replace(/\D/g, "").slice(0, 6);
});
emailCodeInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
        event.preventDefault();
        submitEmailCode();
    }
});

document.getElementById("resendVerification").addEventListener("click", async (event) => {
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

document.getElementById("newApplication").addEventListener("click", (event) => {
    if (currentStudent && currentStudent.verificationRequired) {
        event.preventDefault();
        verifyMessage.textContent = "Please verify your email first, then you can apply.";
        emailCodeInput.focus();
    }
});

// ---------- profile photo ----------

const photoMessage = document.getElementById("photoMessage");

async function sendPhoto(method, body) {
    const response = await fetch("/api/auth/photo", { method, body, credentials: "same-origin" });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || "The photo could not be saved.");
    return result;
}

document.getElementById("photoInput").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        photoMessage.textContent = "Choose a JPG, PNG or WEBP photo.";
        return;
    }
    if (file.size > 2 * 1024 * 1024) {
        photoMessage.textContent = "The photo must be 2 MB or smaller.";
        return;
    }
    const form = new FormData();
    form.append("photo", file);
    photoMessage.textContent = "Uploading…";
    try {
        const result = await sendPhoto("POST", form);
        showProfile(result.student);
        photoMessage.textContent = result.message;
    } catch (error) {
        photoMessage.textContent = error.message;
    }
});

document.getElementById("removePhoto").addEventListener("click", async () => {
    if (!window.confirm("Remove your profile photo?")) return;
    try {
        const result = await sendPhoto("DELETE");
        showProfile(result.student);
        photoMessage.textContent = result.message;
    } catch (error) {
        photoMessage.textContent = error.message;
    }
});

// ---------- page start ----------

document.getElementById("refreshButton").addEventListener("click", loadApplications);

document.getElementById("logoutButton").addEventListener("click", async () => {
    try {
        await window.ERSAuth.logout();
    } finally {
        window.location.href = "login.html";
    }
});

(async function start() {
    let student = null;
    try {
        student = await window.ERSAuth.getCurrentStudent();
    } catch (error) {
        student = null;
    }
    const params = new URLSearchParams(window.location.search);
    if (!student) {
        // keep the application reference so the student lands on it after signing in
        const login = new URL("login.html", window.location.href);
        if (params.get("ref")) login.searchParams.set("ref", params.get("ref"));
        window.location.replace(login.href);
        return;
    }
    showProfile(student);

    if (params.get("verified") === "1") showMessage("Your email address is verified. You can now apply for revaluation.");
    if (params.get("verified") === "0") showMessage("That verification link is invalid or was already used. Enter the 6-digit code from the newest email instead.");

    await loadApplications();
    const ref = params.get("ref");
    if (ref) showDetails(ref, true);
})();
