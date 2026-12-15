// Shared by the admin dashboard and the staff panel: session check, sign-out, change password.
window.ERSStaffPage = {
    async requireSession(role) {
        let session = null;
        try {
            session = await window.ERSWorkflow.getStaffSession();
        } catch (error) {
            session = null;
        }
        if (!session || session.role !== role) {
            window.location.replace("admin-login.html");
            return null;
        }
        this.setupCommon(session);
        return session;
    },

    setupCommon(session) {
        const dialog = document.getElementById("passwordDialog");
        const form = document.getElementById("passwordForm");
        const message = document.getElementById("passwordMessage");
        const open = () => {
            form.reset();
            message.textContent = "";
            dialog.showModal();
        };
        document.getElementById("changePasswordButton").addEventListener("click", open);
        document.querySelectorAll("[data-open-password]").forEach((button) => button.addEventListener("click", open));
        document.getElementById("cancelPassword").addEventListener("click", () => dialog.close());
        form.addEventListener("submit", async (event) => {
            event.preventDefault();
            try {
                const result = await window.ERSWorkflow.changePassword(
                    document.getElementById("currentPassword").value,
                    document.getElementById("newPassword").value
                );
                message.textContent = result.message;
                const banner = document.getElementById("defaultPasswordBanner");
                if (banner) banner.hidden = true;
                window.setTimeout(() => dialog.close(), 1200);
            } catch (error) {
                message.textContent = error.message;
            }
        });
        const banner = document.getElementById("defaultPasswordBanner");
        if (banner) banner.hidden = session.passwordChanged;

        document.getElementById("logoutButton").addEventListener("click", async () => {
            try {
                await window.ERSWorkflow.staffLogout();
            } finally {
                window.location.href = "admin-login.html";
            }
        });
    },

    formatDate(value) {
        if (!value) return "—";
        return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
    },

    isOverdue(request) {
        return request.status === "in_review" && request.dueAt && new Date(request.dueAt).getTime() < Date.now();
    },

    statusClass(request) {
        if (this.isOverdue(request)) return "status-overdue";
        return {
            pending_review: "status-pending",
            in_review: "status-review",
            awaiting_moderation: "status-moderation",
            completed: "status-completed",
            rejected: "status-rejected",
            withdrawn: "status-withdrawn"
        }[request.status] || "status-pending";
    },

    statusText(request) {
        const label = window.ERSWorkflow.statusLabels[request.status] || request.status;
        if (this.isOverdue(request)) return "Overdue";
        if (request.status === "in_review" && request.stage === "moderation") return "In moderation";
        return label;
    },

    renderDocuments(container, request) {
        container.replaceChildren();
        (request.files || []).forEach((file) => {
            const link = document.createElement("a");
            link.href = window.ERSWorkflow.documentUrl(file.fileId);
            link.target = "_blank";
            link.rel = "noopener";
            link.textContent = `${window.ERSWorkflow.docLabels[file.docType] || file.docType} (${(file.size / 1024).toFixed(0)} KB)`;
            container.appendChild(link);
        });
        if (!container.childElementCount) {
            const none = document.createElement("span");
            none.className = "muted";
            none.textContent = request.isSample ? "Sample request — no files uploaded." : "No documents uploaded.";
            container.appendChild(none);
        }
    }
};
