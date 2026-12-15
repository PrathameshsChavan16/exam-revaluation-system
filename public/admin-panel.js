document.addEventListener("DOMContentLoaded", async () => {
    const page = window.ERSStaffPage;
    const workflow = window.ERSWorkflow;
    const session = await page.requireSession("admin");
    if (!session) return;
    document.getElementById("adminName").textContent = `${session.name} · ADMIN`;

    const rowsElement = document.getElementById("requestRows");
    const detailPanel = document.getElementById("requestDetail");
    const actionMessage = document.getElementById("actionMessage");
    const statusLabels = workflow.statusLabels;
    const statusOrder = ["pending_review", "in_review", "awaiting_moderation", "completed", "rejected", "withdrawn"];
    const statusColors = {
        pending_review: "#f5c76b",
        in_review: "#a78bfa",
        awaiting_moderation: "#60c5f1",
        completed: "#71d6a1",
        rejected: "#ff7878",
        withdrawn: "#8d8798"
    };
    let requests = [];
    let staffList = [];
    let selectedReference = null;
    let config = { feePerPaper: 350, paymentProvider: "demo", reviewTargetHours: 48, moderationThreshold: 10 };

    workflow.getConfig().then((loaded) => {
        config = loaded;
        document.getElementById("assignHelp").textContent =
            `The reviewer’s work target will be set to ${config.reviewTargetHours} hours after assignment.`;
        const banner = document.getElementById("paymentModeBanner");
        banner.hidden = false;
        banner.textContent = config.paymentProvider === "razorpay"
            ? "Payments: Razorpay online payment is active. Fee amounts below are verified payments."
            : "Payments: test mode — Razorpay keys are not set in .env, so paid amounts are test payments.";
        if (!config.emailEnabled) {
            banner.textContent += " Email: SMTP is not configured — notification emails are printed in the server console.";
        }
    }).catch(() => {});

    function showError(error) {
        actionMessage.textContent = error.message;
        actionMessage.classList.add("error");
    }

    async function loadRequests() {
        try {
            const [loadedRequests, loadedStaff] = await Promise.all([workflow.readRequests(), workflow.listStaff()]);
            requests = loadedRequests;
            staffList = loadedStaff;
            render();
        } catch (error) {
            if (error.status === 401 || error.status === 403) {
                window.location.replace("admin-login.html");
                return;
            }
            showError(error);
        }
    }
    window.ERSAdminReload = loadRequests;

    function academicStream(course) {
        const name = String(course || "").trim();
        const normalized = name.toLowerCase();
        if (/b\.?tech|engineering/.test(normalized)) return "Engineering";
        if (/bca|mca|computer application|computing/.test(normalized)) return "Computing";
        if (/b\.?sc|m\.?sc|science|data science|information technology/.test(normalized)) return "Science & Technology";
        if (/b\.?com|m\.?com|commerce|accounting/.test(normalized)) return "Commerce";
        if (/bba|mba|business|management/.test(normalized)) return "Business & Management";
        if (/b\.?a\.?|arts|humanit|literature|economics/.test(normalized)) return "Arts & Humanities";
        return name || "Unspecified stream";
    }

    function emptyStatuses() {
        return Object.fromEntries(statusOrder.map((status) => [status, 0]));
    }

    function renderBarChart(container, groups, options = {}) {
        container.replaceChildren();
        if (groups.length === 0) {
            const empty = document.createElement("p");
            empty.className = "chart-empty";
            empty.textContent = "No academic records to display yet.";
            container.appendChild(empty);
            return;
        }
        const max = Math.max(...groups.map((group) => group.count), 1);
        groups.forEach((group) => {
            const row = document.createElement("div");
            row.className = "chart-row";
            row.setAttribute("role", "listitem");
            const heading = document.createElement("div");
            heading.className = "chart-row-heading";
            const label = document.createElement("span");
            label.className = "chart-label";
            label.textContent = group.label;
            const count = document.createElement("strong");
            count.className = "chart-count";
            count.textContent = String(group.count);
            heading.append(label, count);
            const track = document.createElement("div");
            track.className = "chart-track";
            track.setAttribute("role", "img");
            track.setAttribute("aria-label", `${group.label}: ${group.count} ${group.count === 1 ? "application" : "applications"}`);
            if (options.stacked) {
                Object.entries(group.statuses).forEach(([status, statusCount]) => {
                    if (!statusCount) return;
                    const segment = document.createElement("span");
                    segment.className = `chart-segment chart-segment-${status}`;
                    segment.style.width = `${(statusCount / group.count) * 100}%`;
                    segment.title = `${statusLabels[status]}: ${statusCount}`;
                    track.appendChild(segment);
                });
            } else {
                const bar = document.createElement("span");
                bar.className = "chart-bar";
                bar.style.width = `${(group.count / max) * 100}%`;
                track.appendChild(bar);
            }
            row.append(heading, track);
            if (options.stacked) {
                const statusLine = document.createElement("p");
                statusLine.className = "chart-status-line";
                statusLine.textContent = statusOrder
                    .filter((status) => group.statuses[status])
                    .map((status) => `${group.statuses[status]} ${statusLabels[status].toLowerCase()}`)
                    .join(" · ");
                row.appendChild(statusLine);
            }
            container.appendChild(row);
        });
    }

    function renderAcademicAnalytics() {
        document.getElementById("applicationCount").textContent = String(requests.length);
        const totals = emptyStatuses();
        requests.forEach((request) => { if (request.status in totals) totals[request.status] += 1; });
        let offset = 0;
        const stops = statusOrder.map((status) => {
            const start = offset;
            offset += requests.length ? (totals[status] / requests.length) * 100 : 0;
            return `${statusColors[status]} ${start}% ${offset}%`;
        });
        const pie = document.getElementById("statusPie");
        pie.style.background = requests.length ? `conic-gradient(${stops.join(", ")})` : "conic-gradient(#393541 0% 100%)";
        pie.setAttribute("aria-label", statusOrder.map((status) => `${statusLabels[status]}: ${totals[status]}`).join(", "));
        document.getElementById("statusPieTotal").textContent = String(requests.length);
        const legend = document.getElementById("statusPieLegend");
        legend.replaceChildren();
        statusOrder.forEach((status) => {
            const item = document.createElement("div");
            item.className = "pie-legend-item";
            item.setAttribute("role", "listitem");
            const label = document.createElement("span");
            label.className = `pie-legend-label pie-legend-${status}`;
            label.textContent = statusLabels[status];
            const value = document.createElement("strong");
            const percentage = requests.length ? Math.round((totals[status] / requests.length) * 100) : 0;
            value.textContent = `${totals[status]} · ${percentage}%`;
            item.append(label, value);
            legend.appendChild(item);
        });

        const streams = new Map();
        const semesters = new Map();
        requests.forEach((request) => {
            const application = request.application || {};
            const stream = academicStream(application.course);
            if (!streams.has(stream)) streams.set(stream, { label: stream, count: 0, statuses: emptyStatuses() });
            const group = streams.get(stream);
            group.count += 1;
            if (request.status in group.statuses) group.statuses[request.status] += 1;
            const semester = String(application.semester || "Unspecified semester").trim();
            semesters.set(semester, (semesters.get(semester) || 0) + 1);
        });
        const streamGroups = Array.from(streams.values()).sort((a, b) => a.label.localeCompare(b.label));
        const semesterGroups = Array.from(semesters, ([label, count]) => ({ label, count })).sort((a, b) => {
            const an = Number(a.label.match(/\d+/)?.[0]);
            const bn = Number(b.label.match(/\d+/)?.[0]);
            if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
            return a.label.localeCompare(b.label);
        });
        document.getElementById("streamChartTotal").textContent = `${requests.length} ${requests.length === 1 ? "application" : "applications"}`;
        renderBarChart(document.getElementById("streamChart"), streamGroups, { stacked: true });
        renderBarChart(document.getElementById("semesterChart"), semesterGroups);
    }

    function render() {
        renderAcademicAnalytics();
        const count = (predicate) => requests.filter(predicate).length;
        document.getElementById("pendingCount").textContent = count((r) => r.status === "pending_review");
        document.getElementById("reviewCount").textContent = count((r) => r.status === "in_review");
        document.getElementById("moderationCount").textContent = count((r) => r.status === "awaiting_moderation");
        document.getElementById("overdueCount").textContent = count((r) => page.isOverdue(r));
        document.getElementById("completedCount").textContent = count((r) => r.status === "completed");
        document.getElementById("rejectedCount").textContent = count((r) => r.status === "rejected" || r.status === "withdrawn");
        const paid = requests.filter((r) => r.payment && r.payment.status === "paid");
        document.getElementById("paymentCount").textContent = paid.length;
        document.getElementById("paymentTotal").textContent =
            `₹${paid.reduce((total, r) => total + (Number(r.application.amount) || 0), 0).toLocaleString("en-IN")}`;

        const query = document.getElementById("searchRequests").value.trim().toLowerCase();
        const filter = document.getElementById("statusFilter").value;
        const filtered = requests.filter((request) => {
            const a = request.application;
            const matchesText = `${a.applicationReference} ${a.studentName} ${a.rollNumber} ${a.subject}`.toLowerCase().includes(query);
            const matchesStatus = filter === "all" || (filter === "overdue" ? page.isOverdue(request) : request.status === filter);
            return matchesText && matchesStatus;
        });
        rowsElement.replaceChildren();
        filtered.forEach((request) => {
            const a = request.application;
            const row = document.createElement("tr");
            [
                a.applicationReference + (request.isSample ? " · SAMPLE" : ""),
                a.studentName,
                `${a.course} · ${a.subject}`,
                page.formatDate(request.createdAt)
            ].forEach((value) => {
                const cell = document.createElement("td");
                cell.textContent = value;
                row.appendChild(cell);
            });
            const statusCell = document.createElement("td");
            const badge = document.createElement("span");
            badge.className = `status-badge ${page.statusClass(request)}`;
            badge.textContent = page.statusText(request);
            statusCell.appendChild(badge);
            row.appendChild(statusCell);
            const actionCell = document.createElement("td");
            const button = document.createElement("button");
            button.className = "table-button review-button";
            button.type = "button";
            button.textContent = "Review";
            button.addEventListener("click", () => {
                showDetails(a.applicationReference);
                // the details open below the list, so bring them into view
                detailPanel.scrollIntoView({ behavior: "smooth", block: "start" });
            });
            const paymentButton = document.createElement("button");
            paymentButton.className = "table-button payment-record-button";
            paymentButton.type = "button";
            paymentButton.textContent = "Payment";
            paymentButton.setAttribute("aria-label", `View payment record for ${a.applicationReference}`);
            paymentButton.addEventListener("click", () => showPaymentRecord(a.applicationReference));
            actionCell.append(button, paymentButton);
            row.appendChild(actionCell);
            rowsElement.appendChild(row);
        });
        document.getElementById("tableEmpty").hidden = filtered.length > 0;
        if (selectedReference && !detailPanel.hidden) showDetails(selectedReference, false);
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

    function staffName(code) {
        const person = staffList.find((item) => item.id === code);
        return person ? person.name : code;
    }

    function showPaymentRecord(reference) {
        const request = requests.find((item) => item.application.applicationReference === reference);
        if (!request) return;
        const a = request.application;
        const p = request.payment || {};
        const details = document.getElementById("paymentRecordDetails");
        details.replaceChildren();
        const statusText = { paid: "Paid", pending: "Not paid", refund_pending: "Refund pending" }[p.status] || "Not recorded";
        [
            ["Application reference", a.applicationReference],
            ["Student", a.studentName],
            ["Student ID", a.rollNumber],
            ["Payment status", statusText],
            ["Provider", p.provider === "razorpay" ? "Razorpay" : "Test checkout"],
            ["Preferred method", a.paymentMode],
            ["Papers", a.paperCount],
            ["Amount", `₹${(Number(a.amount) || 0).toLocaleString("en-IN")}`],
            ["Transaction reference", request.transaction ? request.transaction.transactionId : "—"],
            ["Paid on", request.transaction ? request.transaction.transactionTime : "—"]
        ].forEach(([label, value]) => addDetail(details, label, value));
        document.getElementById("paymentRecordNote").textContent = p.provider === "razorpay"
            ? "Verified with Razorpay using the payment signature. Cross-check the payment ID in the Razorpay dashboard."
            : "Test-mode payment: no money was received. Add Razorpay keys to accept real payments.";
        document.getElementById("paymentRecordDialog").showModal();
    }

    function fillStaffSelect(select, exclude = []) {
        select.replaceChildren();
        staffList.filter((person) => !exclude.includes(person.id)).forEach((person) => {
            const option = document.createElement("option");
            option.value = person.id;
            const active = requests.filter((item) => item.assignedStaffId === person.id && item.status === "in_review").length;
            option.textContent = `${person.name} · ${active} active`;
            select.appendChild(option);
        });
    }

    function showDetails(reference, clearMessage = true) {
        const request = requests.find((item) => item.application.applicationReference === reference);
        if (!request) return;
        selectedReference = reference;
        detailPanel.hidden = false;
        if (clearMessage) {
            actionMessage.textContent = "";
            actionMessage.classList.remove("error");
        }
        const a = request.application;
        document.getElementById("detailTitle").textContent = `${a.applicationReference}${request.isSample ? " · Fictional sample" : ""}`;
        const badge = document.getElementById("detailStatus");
        badge.className = `status-badge ${page.statusClass(request)}`;
        badge.textContent = page.statusText(request);
        const grid = document.getElementById("detailGrid");
        grid.replaceChildren();
        [
            ["Student", a.studentName],
            ["Student ID", a.rollNumber],
            ["Email", a.email],
            ["Phone", a.phone],
            ["Course / semester", `${a.course} · ${a.semester}`],
            ["Exam session", a.examSession],
            ["Subject", a.subject],
            ["Paper code", a.paperCode],
            ["Papers", a.paperCount],
            ["Reason", a.reason],
            ["Official marks (from results)", request.officialMarks ?? "Results not imported for this session"],
            ["Transaction", request.transaction ? request.transaction.transactionId : "Not paid"],
            ["Review target", request.dueAt ? page.formatDate(request.dueAt) : "—"],
            ["Current examiner", request.assignedStaffId ? staffName(request.assignedStaffId) : "—"]
        ].forEach(([label, value]) => addDetail(grid, label, value));
        page.renderDocuments(document.getElementById("detailDocuments"), request);

        document.getElementById("existingRemark").textContent = [
            request.remarks ? `Remark: ${request.remarks}` : "",
            request.firstResult ? `First examiner (${request.firstResult.recordedBy}): ${request.firstResult.previousMarks} → ${request.firstResult.revisedMarks}` : "",
            request.result ? `Final result: ${request.result.previousMarks} → ${request.result.revisedMarks} · ${request.result.staffRemark}` : ""
        ].filter(Boolean).join(" | ");
        const history = document.getElementById("examinerHistory");
        history.replaceChildren();
        (request.examiners || []).forEach((entry) => {
            const item = document.createElement("li");
            item.textContent = `${entry.role === "moderator" ? "Moderator" : "Examiner"}: ${staffName(entry.staffId)} — assigned ${page.formatDate(entry.assignedAt)}`;
            history.appendChild(item);
        });

        const pending = request.status === "pending_review";
        const moderation = request.status === "awaiting_moderation";
        const inReview = request.status === "in_review";
        document.getElementById("reviewActions").hidden = !pending;
        document.getElementById("moderationActions").hidden = !moderation;
        document.getElementById("reassignActions").hidden = !inReview;
        const firstExaminer = request.firstResult ? request.firstResult.staffId : null;
        if (pending) fillStaffSelect(document.getElementById("assignStaff"));
        if (moderation) {
            fillStaffSelect(document.getElementById("moderatorStaff"), [firstExaminer]);
            document.getElementById("moderationSummary").textContent =
                `The first examiner changed the marks from ${request.firstResult.previousMarks} to ${request.firstResult.revisedMarks} ` +
                `(${Math.abs(request.firstResult.revisedMarks - request.firstResult.previousMarks)} marks, limit ${config.moderationThreshold}). ` +
                "A second examiner must confirm the result.";
        }
        if (inReview) {
            fillStaffSelect(document.getElementById("reassignStaff"),
                [request.assignedStaffId, ...(request.stage === "moderation" ? [firstExaminer] : [])]);
        }
        document.getElementById("rejectRemark").value = "";
        document.getElementById("rejectRequest").disabled = true;
    }

    async function runAction(action, successText) {
        if (!selectedReference) return;
        try {
            await action();
            actionMessage.classList.remove("error");
            actionMessage.textContent = successText;
            await loadRequests();
        } catch (error) {
            showError(error);
        }
    }

    document.getElementById("approveRequest").addEventListener("click", () => runAction(
        () => workflow.approveRequest(selectedReference, document.getElementById("assignStaff").value),
        "Request approved and assigned. The examiner and the student have been notified."
    ));
    document.getElementById("assignModerator").addEventListener("click", () => runAction(
        () => workflow.approveRequest(selectedReference, document.getElementById("moderatorStaff").value),
        "Sent to the second examiner for moderation."
    ));
    document.getElementById("reassignRequest").addEventListener("click", () => runAction(
        () => workflow.reassignRequest(selectedReference, document.getElementById("reassignStaff").value),
        "Request reassigned with a new review target."
    ));
    document.getElementById("rejectRemark").addEventListener("input", (event) => {
        document.getElementById("rejectRequest").disabled = !event.target.value.trim();
    });
    document.getElementById("rejectRequest").addEventListener("click", () => {
        const remark = document.getElementById("rejectRemark").value.trim();
        if (!remark) return;
        runAction(() => workflow.rejectRequest(selectedReference, remark), "Request rejected. The student has been notified and the fee is marked for refund.");
    });

    document.getElementById("searchRequests").addEventListener("input", render);
    document.getElementById("statusFilter").addEventListener("change", render);
    document.getElementById("refreshButton").addEventListener("click", loadRequests);
    document.getElementById("closePaymentRecord").addEventListener("click", () => {
        document.getElementById("paymentRecordDialog").close();
    });
    loadRequests();
});
