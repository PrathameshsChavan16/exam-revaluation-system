document.addEventListener("DOMContentLoaded", async () => {
    const page = window.ERSStaffPage;
    const workflow = window.ERSWorkflow;
    const session = await page.requireSession("staff");
    if (!session) return;

    let requests = [];
    let selectedReference = null;
    const rows = document.getElementById("assignmentRows");
    const reviewPanel = document.getElementById("reviewPanel");
    document.getElementById("staffName").textContent = `${session.name} · STAFF`;

    workflow.getConfig().then((config) => {
        document.getElementById("ruleBanner").textContent =
            `A change of ${config.moderationThreshold} marks or more is sent to a second examiner (moderation) before it becomes final.`;
        document.getElementById("targetNote").textContent = `Review target: within ${config.reviewTargetHours} hours after assignment`;
    }).catch(() => {});

    function showMessage(text, error = false) {
        const element = document.getElementById("saveMessage");
        element.textContent = text;
        element.classList.toggle("error", error);
    }

    async function loadRequests() {
        try {
            requests = await workflow.readRequests();
            render();
        } catch (error) {
            if (error.status === 401 || error.status === 403) {
                window.location.replace("admin-login.html");
                return;
            }
            showMessage(error.message, true);
        }
    }

    const isMine = (request) => request.assignedStaffId === session.staffId;
    const reviewedByMe = (request) =>
        (request.firstResult && request.firstResult.staffId === session.staffId) ||
        (request.result && request.result.staffId === session.staffId);

    function render() {
        const active = requests.filter((request) => isMine(request) && request.status === "in_review");
        const now = Date.now();
        const dueSoon = active.filter((request) => request.dueAt && new Date(request.dueAt).getTime() - now <= 24 * 3600 * 1000 && new Date(request.dueAt).getTime() >= now);
        document.getElementById("activeCount").textContent = active.length;
        document.getElementById("dueCount").textContent = dueSoon.length;
        document.getElementById("overdueCount").textContent = active.filter((request) => page.isOverdue(request)).length;
        document.getElementById("completedCount").textContent = requests.filter(reviewedByMe).length;

        const visible = requests.filter((request) => isMine(request) || reviewedByMe(request));
        rows.replaceChildren();
        visible.forEach((request) => {
            const a = request.application;
            const open = isMine(request) && request.status === "in_review";
            const row = document.createElement("tr");
            [
                a.applicationReference + (request.isSample ? " · SAMPLE" : ""),
                a.studentName,
                a.subject,
                page.formatDate(request.assignedAt),
                open ? page.formatDate(request.dueAt) : "—"
            ].forEach((value, index) => {
                const cell = document.createElement("td");
                cell.textContent = value;
                if (index === 4 && page.isOverdue(request)) cell.className = "request-due overdue";
                row.appendChild(cell);
            });
            const statusCell = document.createElement("td");
            const badge = document.createElement("span");
            badge.className = `status-badge ${page.statusClass(request)}`;
            badge.textContent = open ? page.statusText(request) : (request.status === "in_review" ? "With another examiner" : page.statusText(request));
            statusCell.appendChild(badge);
            row.appendChild(statusCell);
            const actionCell = document.createElement("td");
            const button = document.createElement("button");
            button.className = "table-button";
            button.type = "button";
            button.textContent = open ? "Review" : "View";
            button.addEventListener("click", () => {
                showReview(a.applicationReference);
                reviewPanel.scrollIntoView({ behavior: "smooth", block: "start" });
            });
            actionCell.appendChild(button);
            row.appendChild(actionCell);
            rows.appendChild(row);
        });
        document.getElementById("assignmentEmpty").hidden = visible.length > 0;
        if (selectedReference && !reviewPanel.hidden) showReview(selectedReference, false);
    }

    function addDetail(grid, label, value) {
        const item = document.createElement("div");
        item.className = "detail-item";
        const term = document.createElement("span");
        term.textContent = label;
        const content = document.createElement("strong");
        content.textContent = value === null || value === undefined || value === "" ? "Not provided" : String(value);
        item.append(term, content);
        grid.appendChild(item);
    }

    function showReview(reference, clearMessage = true) {
        const request = requests.find((item) => item.application.applicationReference === reference);
        if (!request) return;
        selectedReference = reference;
        reviewPanel.hidden = false;
        if (clearMessage) showMessage("");
        const a = request.application;
        const open = isMine(request) && request.status === "in_review";
        const moderation = request.stage === "moderation";
        document.getElementById("reviewTitle").textContent = `${a.applicationReference}${request.isSample ? " · Fictional sample" : ""}`;
        document.getElementById("reviewEyebrow").textContent = moderation ? "MODERATION (SECOND EXAMINER)" : "MARKS REVIEW";
        const badge = document.getElementById("reviewStatus");
        badge.className = `status-badge ${page.statusClass(request)}`;
        badge.textContent = page.statusText(request);

        const grid = document.getElementById("studentDetails");
        grid.replaceChildren();
        [
            ["Student", a.studentName],
            ["Student ID", a.rollNumber],
            ["Course / semester", `${a.course} · ${a.semester}`],
            ["Exam session", a.examSession],
            ["Subject", a.subject],
            ["Paper code", a.paperCode],
            ["Student's reason", a.reason],
            ["Review target", page.formatDate(request.dueAt)]
        ].forEach(([label, value]) => addDetail(grid, label, value));
        page.renderDocuments(document.getElementById("reviewDocuments"), request);

        const note = document.getElementById("moderationNote");
        note.hidden = !(moderation && request.firstResult);
        if (!note.hidden) {
            note.textContent = `First examiner (${request.firstResult.recordedBy}) changed the marks from ` +
                `${request.firstResult.previousMarks} to ${request.firstResult.revisedMarks}: "${request.firstResult.staffRemark}". ` +
                "Your marks will be the final result.";
        }

        const fixedPrevious = request.officialMarks ?? (request.firstResult ? request.firstResult.previousMarks : null);
        const shown = isMine(request) ? null : (reviewedByMe(request) ? (request.firstResult && request.firstResult.staffId === session.staffId ? request.firstResult : request.result) : null);
        const previous = document.getElementById("previousMarks");
        const revised = document.getElementById("revisedMarks");
        const remark = document.getElementById("staffRemark");
        previous.value = shown ? shown.previousMarks : (fixedPrevious ?? "");
        revised.value = shown ? shown.revisedMarks : "";
        remark.value = shown ? shown.staffRemark : "";
        previous.readOnly = !open || fixedPrevious !== null;
        revised.readOnly = !open;
        remark.readOnly = !open;
        document.getElementById("marksHelp").textContent = fixedPrevious !== null && open
            ? "The original marks come from the official results and cannot be changed."
            : "Enter the marks after re-checking the answer paper.";
        document.querySelector("#marksForm button[type='submit']").disabled = !open;
        if (!open && shown) {
            showMessage(request.status === "awaiting_moderation" || (request.status === "in_review" && !isMine(request))
                ? "Your marks were recorded and sent for moderation."
                : `Final result: ${request.result ? `${request.result.previousMarks} → ${request.result.revisedMarks}` : "pending"}.`);
        }
    }

    document.getElementById("marksForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!selectedReference) return;
        const previous = Number(document.getElementById("previousMarks").value);
        const revised = Number(document.getElementById("revisedMarks").value);
        const remark = document.getElementById("staffRemark").value.trim();
        if (!Number.isFinite(previous) || !Number.isFinite(revised) || previous < 0 || previous > 100 || revised < 0 || revised > 100 || remark.length < 5) {
            showMessage("Enter marks from 0 to 100 and a work note of at least 5 characters.", true);
            return;
        }
        try {
            const result = await workflow.recordResult(selectedReference, { previousMarks: previous, revisedMarks: revised, staffRemark: remark });
            await loadRequests();
            showMessage(result.moderation
                ? "Marks saved. Because the change is large, the request goes to a second examiner for moderation."
                : "Marks saved. The review is complete and the student has been notified.");
        } catch (error) {
            showMessage(error.message, true);
        }
    });

    document.getElementById("refreshButton").addEventListener("click", loadRequests);
    loadRequests();
});
