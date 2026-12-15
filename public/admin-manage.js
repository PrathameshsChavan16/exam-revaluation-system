// Admin dashboard: staff accounts, notices and official results.
document.addEventListener("DOMContentLoaded", () => {
    const admin = window.ERSWorkflow.admin;
    const say = (id, text, error = false) => {
        const element = document.getElementById(id);
        element.textContent = text;
        element.classList.toggle("error", error);
    };
    const cell = (text) => {
        const td = document.createElement("td");
        td.textContent = text;
        return td;
    };
    const smallButton = (text, onClick, danger = false) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `table-button${danger ? " button-danger" : ""}`;
        button.textContent = text;
        button.addEventListener("click", onClick);
        return button;
    };
    const reloadRequests = () => window.ERSAdminReload && window.ERSAdminReload();

    // ---------------- staff accounts ----------------
    async function loadStaff() {
        try {
            const people = await admin.staff();
            const rows = document.getElementById("staffRows");
            rows.replaceChildren();
            people.filter((person) => person.role === "staff").forEach((person) => {
                const row = document.createElement("tr");
                row.append(cell(person.name), cell(person.email), cell(String(person.activeAssignments)));
                const status = document.createElement("td");
                const badge = document.createElement("span");
                badge.className = `status-badge ${person.active ? "status-completed" : "status-withdrawn"}`;
                badge.textContent = person.active ? "Active" : "Inactive";
                status.appendChild(badge);
                row.appendChild(status);
                const actions = document.createElement("td");
                const wrap = document.createElement("div");
                wrap.className = "row-actions";
                wrap.append(
                    smallButton(person.active ? "Deactivate" : "Activate", async () => {
                        try {
                            const result = await admin.setStaffActive(person.id, !person.active);
                            say("staffMessage", person.active && result.openAssignments
                                ? `${person.name} deactivated. Reassign their ${result.openAssignments} open review(s) from the request list.`
                                : `${person.name} is now ${person.active ? "inactive" : "active"}.`);
                            loadStaff();
                            reloadRequests();
                        } catch (error) {
                            say("staffMessage", error.message, true);
                        }
                    }, person.active),
                    smallButton("Reset password", async () => {
                        const password = window.prompt(`New temporary password for ${person.name} (min 8 characters):`);
                        if (!password) return;
                        try {
                            say("staffMessage", (await admin.resetStaffPassword(person.id, password)).message);
                        } catch (error) {
                            say("staffMessage", error.message, true);
                        }
                    })
                );
                actions.appendChild(wrap);
                row.appendChild(actions);
                rows.appendChild(row);
            });
        } catch (error) {
            say("staffMessage", error.message, true);
        }
    }

    document.getElementById("addStaffForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
            const result = await admin.addStaff({
                fullName: document.getElementById("newStaffName").value.trim(),
                email: document.getElementById("newStaffEmail").value.trim(),
                password: document.getElementById("newStaffPassword").value
            });
            say("staffMessage", `${result.staff.name} added. Share the temporary password with them privately.`);
            event.target.reset();
            loadStaff();
            reloadRequests();
        } catch (error) {
            say("staffMessage", error.message, true);
        }
    });

    // ---------------- notices ----------------
    let editingNoticeId = null;
    const toInputDate = (value) => {
        const date = new Date(value);
        const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
        return local.toISOString().slice(0, 10);
    };
    const shortDate = (value) => new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));

    async function loadNotices() {
        try {
            const notices = await admin.notices();
            const rows = document.getElementById("noticeAdminRows");
            rows.replaceChildren();
            notices.forEach((notice) => {
                const row = document.createElement("tr");
                row.append(cell(notice.course + (notice.isOpen ? " · open" : "")), cell(notice.semester), cell(shortDate(notice.startDate)), cell(shortDate(notice.lastDate)));
                const actions = document.createElement("td");
                const wrap = document.createElement("div");
                wrap.className = "row-actions";
                wrap.append(
                    smallButton("Edit", () => {
                        editingNoticeId = notice.id;
                        document.getElementById("noticeCourse").value = notice.course;
                        document.getElementById("noticeSemester").value = notice.semester;
                        document.getElementById("noticeStart").value = toInputDate(notice.startDate);
                        document.getElementById("noticeEnd").value = toInputDate(notice.lastDate);
                        document.getElementById("noticeSession").value = notice.examSession || "";
                        document.getElementById("noticeDetails").value = notice.details || "";
                        document.getElementById("noticeSubmit").textContent = "Save changes";
                        document.getElementById("noticeCourse").focus();
                    }),
                    smallButton("Delete", async () => {
                        if (!window.confirm(`Delete the ${notice.course} ${notice.semester} notice?`)) return;
                        try {
                            await admin.deleteNotice(notice.id);
                            say("noticeMessage", "Notice deleted.");
                            loadNotices();
                        } catch (error) {
                            say("noticeMessage", error.message, true);
                        }
                    }, true)
                );
                actions.appendChild(wrap);
                row.appendChild(actions);
                rows.appendChild(row);
            });
        } catch (error) {
            say("noticeMessage", error.message, true);
        }
    }

    document.getElementById("noticeForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const notice = {
            course: document.getElementById("noticeCourse").value.trim(),
            semester: document.getElementById("noticeSemester").value.trim(),
            startDate: document.getElementById("noticeStart").value,
            lastDate: document.getElementById("noticeEnd").value,
            examSession: document.getElementById("noticeSession").value.trim(),
            details: document.getElementById("noticeDetails").value.trim()
        };
        try {
            if (editingNoticeId) await admin.updateNotice(editingNoticeId, notice);
            else await admin.addNotice(notice);
            say("noticeMessage", editingNoticeId ? "Notice updated." : "Notice published on the home page.");
            editingNoticeId = null;
            document.getElementById("noticeSubmit").textContent = "Publish notice";
            event.target.reset();
            loadNotices();
        } catch (error) {
            say("noticeMessage", error.message, true);
        }
    });

    // ---------------- official results ----------------
    function parseCsv(text) {
        const rows = [];
        let row = [];
        let field = "";
        let quoted = false;
        for (let i = 0; i < text.length; i += 1) {
            const ch = text[i];
            if (quoted) {
                if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
                else if (ch === '"') quoted = false;
                else field += ch;
            } else if (ch === '"') quoted = true;
            else if (ch === ",") { row.push(field); field = ""; }
            else if (ch === "\n" || ch === "\r") {
                if (ch === "\r" && text[i + 1] === "\n") i += 1;
                row.push(field); field = "";
                if (row.some((value) => value.trim())) rows.push(row);
                row = [];
            } else field += ch;
        }
        row.push(field);
        if (row.some((value) => value.trim())) rows.push(row);
        return rows;
    }

    async function loadResultSummary() {
        try {
            const sessions = await admin.resultSummary();
            const box = document.getElementById("resultSessions");
            box.replaceChildren();
            if (!sessions.length) {
                box.textContent = "No results imported yet — applications are accepted without results verification.";
                return;
            }
            sessions.forEach((session) => {
                const line = document.createElement("div");
                line.append(`${session.examSession}: ${session.count} result rows `);
                line.appendChild(smallButton("Remove", async () => {
                    if (!window.confirm(`Remove all imported results for ${session.examSession}?`)) return;
                    try {
                        const result = await admin.deleteResults(session.examSession);
                        say("resultsMessage", `${result.deleted} rows removed.`);
                        loadResultSummary();
                    } catch (error) {
                        say("resultsMessage", error.message, true);
                    }
                }, true));
                box.appendChild(line);
            });
        } catch (error) {
            say("resultsMessage", error.message, true);
        }
    }

    document.getElementById("resultsForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const file = document.getElementById("resultsFile").files[0];
        if (!file) return;
        if (file.size > 800 * 1024) {
            say("resultsMessage", "The CSV file is too large (maximum 800 KB). Split it by exam session.", true);
            return;
        }
        const table = parseCsv(await file.text());
        if (table.length < 2) {
            say("resultsMessage", "The CSV needs a header row and at least one result row.", true);
            return;
        }
        const header = table[0].map((name) => name.trim().toLowerCase());
        const columns = ["rollnumber", "studentname", "examsession", "subject", "papercode", "marks"];
        const missing = columns.filter((name) => name !== "studentname" && !header.includes(name));
        if (missing.length) {
            say("resultsMessage", `Missing column(s): ${missing.join(", ")}.`, true);
            return;
        }
        const index = Object.fromEntries(columns.map((name) => [name, header.indexOf(name)]));
        const rows = table.slice(1).map((values) => ({
            rollNumber: (values[index.rollnumber] || "").trim(),
            studentName: index.studentname >= 0 ? (values[index.studentname] || "").trim() : "",
            examSession: (values[index.examsession] || "").trim(),
            subject: (values[index.subject] || "").trim(),
            paperCode: (values[index.papercode] || "").trim(),
            marks: Number(values[index.marks])
        }));
        try {
            const result = await admin.importResults(rows);
            const problems = result.errors.map((item) => `row ${item.row + 1}: ${item.message}`).join("; ");
            say("resultsMessage", `${result.imported} results imported${result.rejected ? `, ${result.rejected} skipped (${problems})` : ""}.`, result.rejected > 0);
            event.target.reset();
            loadResultSummary();
        } catch (error) {
            say("resultsMessage", error.message, true);
        }
    });

    // ---------------- student feedback ----------------
    let feedbackItems = [];

    function renderFeedback() {
        const filter = document.getElementById("feedbackFilter").value;
        const visible = feedbackItems.filter((item) => filter === "all" || (filter === "new" ? !item.reviewed : item.reviewed));
        const rows = document.getElementById("feedbackRows");
        rows.replaceChildren();
        document.getElementById("feedbackEmpty").hidden = visible.length > 0;
        visible.forEach((item) => {
            const row = document.createElement("tr");
            if (!item.reviewed) row.className = "feedback-new";
            const from = item.name || "Anonymous";
            const fromCell = cell(from + (item.fromStudent ? " (student)" : ""));
            if (item.email) {
                const mail = document.createElement("a");
                mail.href = "mailto:" + item.email;
                mail.textContent = item.email;
                mail.className = "feedback-mail";
                fromCell.appendChild(document.createElement("br"));
                fromCell.appendChild(mail);
            }
            const stars = cell("★".repeat(item.rating) + "☆".repeat(5 - item.rating));
            stars.className = "feedback-stars";
            stars.title = `${item.rating} out of 5`;
            const message = cell(item.message);
            message.className = "feedback-text";
            const status = document.createElement("td");
            const badge = document.createElement("span");
            badge.className = `status-badge ${item.reviewed ? "status-completed" : "status-pending"}`;
            badge.textContent = item.reviewed ? "Reviewed" : "New";
            status.appendChild(badge);
            const actions = document.createElement("td");
            const wrap = document.createElement("div");
            wrap.className = "row-actions";
            wrap.append(
                smallButton(item.reviewed ? "Mark new" : "Mark reviewed", async () => {
                    try {
                        await admin.setFeedbackReviewed(item.id, !item.reviewed);
                        loadFeedback();
                    } catch (error) {
                        say("feedbackAdminMessage", error.message, true);
                    }
                }),
                smallButton("Delete", async () => {
                    if (!window.confirm("Delete this feedback?")) return;
                    try {
                        await admin.deleteFeedback(item.id);
                        say("feedbackAdminMessage", "Feedback deleted.");
                        loadFeedback();
                    } catch (error) {
                        say("feedbackAdminMessage", error.message, true);
                    }
                }, true)
            );
            actions.appendChild(wrap);
            row.append(cell(new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(item.createdAt))), fromCell, cell(item.category), stars, message, status, actions);
            rows.appendChild(row);
        });
    }

    async function loadFeedback() {
        try {
            const result = await admin.feedback();
            feedbackItems = result.feedback;
            document.getElementById("feedbackTotal").textContent = result.summary.total;
            document.getElementById("feedbackNew").textContent = result.summary.unread;
            document.getElementById("feedbackAverage").textContent = result.summary.averageRating === null ? "—" : `${result.summary.averageRating} ★`;
            renderFeedback();
        } catch (error) {
            say("feedbackAdminMessage", error.message, true);
        }
    }

    document.getElementById("feedbackFilter").addEventListener("change", renderFeedback);
    document.getElementById("refreshFeedback").addEventListener("click", loadFeedback);

    loadStaff();
    loadNotices();
    loadResultSummary();
    loadFeedback();
});
