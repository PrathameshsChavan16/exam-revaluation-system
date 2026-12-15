// =====================================================================
// ERSWorkflow — browser client for the Exam Revaluation System REST API.
// All data is stored on the server in MongoDB; the site must be opened
// through the server (npm start → http://127.0.0.1:3000).
// =====================================================================
(function () {
    if (window.location.protocol === "file:") {
        document.addEventListener("DOMContentLoaded", function () {
            const note = document.createElement("p");
            note.style.cssText = "margin:0;padding:12px;background:#5b1d1d;color:#fff;text-align:center;font:14px Arial";
            note.textContent = "This page was opened as a file. Start the server with npm start and open http://127.0.0.1:3000 instead.";
            document.body.prepend(note);
        });
    }

    function api(path, options) {
        const isForm = options && options.body instanceof FormData;
        return fetch(path, {
            ...options,
            credentials: "same-origin",
            headers: isForm ? (options.headers || {}) : { "Content-Type": "application/json", ...(options && options.headers) }
        }).then(async function (response) {
            let result = null;
            if (response.status !== 204) {
                try {
                    result = await response.json();
                } catch (error) {
                    throw new Error("The server response was not JSON. Check that the backend is running.");
                }
            }
            if (!response.ok) {
                const error = new Error(result && result.message
                    ? result.message
                    : "The request could not be completed. Please try again.");
                error.status = response.status;
                error.body = result;
                throw error;
            }
            return result;
        }).catch(function (error) {
            if (error instanceof TypeError) {
                throw new Error("The server is not reachable. Start the backend with npm start and try again.");
            }
            throw error;
        });
    }

    const get = (path) => api(path, { method: "GET" });
    const send = (method, path, body) => api(path, { method: method, body: JSON.stringify(body || {}) });
    const post = (path, body) => send("POST", path, body);
    const ref = (reference) => encodeURIComponent(reference);

    let configPromise = null;

    window.ERSWorkflow = {
        // configuration
        getConfig() {
            if (!configPromise) configPromise = get("/api/config");
            return configPromise;
        },

        // admin / staff sessions
        async staffLogin(role, email, password) {
            return (await post("/api/staff/login", { role: role, email: email, password: password })).session;
        },
        async getStaffSession() {
            try {
                return (await get("/api/staff/me")).session;
            } catch (error) {
                if (error.status === 401) return null;
                throw error;
            }
        },
        async staffLogout() { await post("/api/staff/logout"); },
        async changePassword(currentPassword, newPassword) {
            return post("/api/staff/change-password", { currentPassword: currentPassword, newPassword: newPassword });
        },
        async listStaff() { return (await get("/api/staff/reviewers")).staff; },

        // requests (admin / staff)
        async readRequests() { return (await get("/api/requests")).requests; },
        async approveRequest(reference, staffId) {
            return (await post(`/api/requests/${ref(reference)}/approve`, { staffId: staffId })).request;
        },
        async reassignRequest(reference, staffId) {
            return (await post(`/api/requests/${ref(reference)}/reassign`, { staffId: staffId })).request;
        },
        async rejectRequest(reference, remarks) {
            return (await post(`/api/requests/${ref(reference)}/reject`, { remarks: remarks })).request;
        },
        async recordResult(reference, marks) {
            return post(`/api/requests/${ref(reference)}/result`, marks);
        },
        documentUrl(fileId) { return `/api/documents/${encodeURIComponent(fileId)}`; },

        // requests (student)
        async submitApplication(formData) {
            return (await api("/api/requests", { method: "POST", body: formData })).request;
        },
        async myRequest(reference) { return (await get(`/api/requests/mine/${ref(reference)}`)).request; },
        async myRequests() { return (await get("/api/requests/mine")).requests; },
        async withdraw(reference) { return (await post(`/api/requests/${ref(reference)}/withdraw`)).request; },
        async payDemo(reference, code) { return (await post(`/api/payments/${ref(reference)}/demo`, { code: code })).request; },
        async createOrder(reference) { return post(`/api/payments/${ref(reference)}/order`); },
        async verifyPayment(reference, response) {
            return (await post(`/api/payments/${ref(reference)}/verify`, response)).request;
        },

        // admin management
        admin: {
            async staff() { return (await get("/api/admin/staff")).staff; },
            async addStaff(details) { return post("/api/admin/staff", details); },
            async setStaffActive(code, active) { return send("PATCH", `/api/admin/staff/${ref(code)}`, { active: active }); },
            async resetStaffPassword(code, password) { return post(`/api/admin/staff/${ref(code)}/reset-password`, { password: password }); },
            async notices() { return (await get("/api/notices")).notices; },
            async addNotice(notice) { return post("/api/admin/notices", notice); },
            async updateNotice(id, notice) { return send("PUT", `/api/admin/notices/${ref(id)}`, notice); },
            async deleteNotice(id) { return api(`/api/admin/notices/${ref(id)}`, { method: "DELETE" }); },
            async importResults(rows) { return post("/api/admin/results", { rows: rows }); },
            async resultSummary() { return (await get("/api/admin/results/summary")).sessions; },
            async deleteResults(session) { return api(`/api/admin/results?examSession=${encodeURIComponent(session)}`, { method: "DELETE" }); },
            async feedback() { return get("/api/admin/feedback"); },
            async setFeedbackReviewed(id, reviewed) { return send("PATCH", `/api/admin/feedback/${ref(id)}`, { reviewed: reviewed }); },
            async deleteFeedback(id) { return api(`/api/admin/feedback/${ref(id)}`, { method: "DELETE" }); }
        },

        statusLabels: {
            payment_pending: "Payment pending",
            pending_review: "Awaiting review",
            in_review: "In review",
            awaiting_moderation: "Awaiting moderation",
            completed: "Completed",
            rejected: "Rejected",
            withdrawn: "Withdrawn"
        },
        docLabels: {
            studentIdDocument: "Student ID card",
            marksheet: "Marksheet",
            admitCard: "Hall ticket",
            feeReceipt: "Fee receipt"
        },
        isLocalMode() { return false; }
    };
})();
