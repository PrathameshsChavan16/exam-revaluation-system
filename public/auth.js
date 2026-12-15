(function () {
    const params = new URLSearchParams(window.location.search);
    const demoMode = window.location.protocol === "file:";
    const accountsKey = "ers.demo.accounts.v1";
    const sessionKey = "ers.demo.session.v1";
    const passwordIterations = 120000;

    function readAccounts() {
        try {
            const saved = window.localStorage.getItem(accountsKey);
            const accounts = saved ? JSON.parse(saved) : [];
            if (!Array.isArray(accounts)) {
                throw new Error("Stored demo account data is invalid. Clear this site's local storage and try again.");
            }
            return accounts;
        } catch (error) {
            if (error instanceof SyntaxError) {
                throw new Error("Stored demo account data could not be read. Clear this site's local storage and try again.");
            }
            if (error instanceof DOMException || error instanceof TypeError) {
                throw new Error("Browser storage is unavailable. Enable local storage for this site and try again.");
            }
            throw error;
        }
    }

    function writeAccounts(accounts) {
        try {
            window.localStorage.setItem(accountsKey, JSON.stringify(accounts));
        } catch (error) {
            if (error instanceof DOMException || error instanceof TypeError) {
                throw new Error("Could not save this demo account in browser storage. Check available storage and try again.");
            }
            throw error;
        }
    }

    function bytesToHex(bytes) {
        return Array.from(bytes, function (byte) {
            return byte.toString(16).padStart(2, "0");
        }).join("");
    }

    function getRandomSalt() {
        if (!window.crypto || !window.crypto.subtle) {
            throw new Error("Secure password hashing is unavailable here. Open the site on localhost and use the demo link.");
        }
        return window.crypto.getRandomValues(new Uint8Array(16));
    }

    function hexToBytes(hex) {
        const bytes = new Uint8Array(hex.length / 2);
        for (let index = 0; index < bytes.length; index += 1) {
            bytes[index] = parseInt(hex.slice(index * 2, index * 2 + 2), 16);
        }
        return bytes;
    }

    async function hashPassword(password, salt) {
        if (!window.crypto || !window.crypto.subtle) {
            throw new Error("Secure password hashing is unavailable here. Open the site on localhost and use the demo link.");
        }

        const keyMaterial = await window.crypto.subtle.importKey(
            "raw",
            new TextEncoder().encode(password),
            "PBKDF2",
            false,
            ["deriveBits"]
        );
        const bits = await window.crypto.subtle.deriveBits({
            name: "PBKDF2",
            salt: salt,
            iterations: passwordIterations,
            hash: "SHA-256"
        }, keyMaterial, 256);
        return bytesToHex(new Uint8Array(bits));
    }

    function publicStudent(account) {
        return {
            fullName: account.fullName,
            studentId: account.studentId,
            email: account.email,
            mobile: account.mobile,
            course: account.course,
            semester: account.semester
        };
    }

    async function registerDemoStudent(details) {
        const accounts = readAccounts();
        const normalizedEmail = details.email.trim().toLowerCase();
        if (accounts.some(function (account) {
            return account.email.toLowerCase() === normalizedEmail;
        })) {
            throw new Error("An account with this email already exists in this browser. Sign in instead.");
        }
        if (accounts.some(function (account) {
            return account.studentId.toLowerCase() === details.studentId.trim().toLowerCase();
        })) {
            throw new Error("An account with this student ID already exists in this browser.");
        }

        const salt = getRandomSalt();
        const account = {
            fullName: details.fullName.trim(),
            studentId: details.studentId.trim(),
            email: normalizedEmail,
            mobile: details.mobile.trim(),
            course: details.course,
            semester: details.semester,
            salt: bytesToHex(salt),
            passwordHash: await hashPassword(details.password, salt)
        };
        accounts.push(account);
        writeAccounts(accounts);
        return publicStudent(account);
    }

    async function authenticateDemoStudent(email, password) {
        const normalizedEmail = email.trim().toLowerCase();
        const account = readAccounts().find(function (candidate) {
            return candidate.email.toLowerCase() === normalizedEmail;
        });
        if (!account) {
            throw new Error("No demo account was found for this email in this browser. Create an account first.");
        }

        const passwordHash = await hashPassword(password, hexToBytes(account.salt));
        if (passwordHash !== account.passwordHash) {
            throw new Error("Incorrect password. Check your password and try again.");
        }

        const student = publicStudent(account);
        try {
            window.sessionStorage.setItem(sessionKey, JSON.stringify(student));
        } catch (error) {
            if (error instanceof DOMException || error instanceof TypeError) {
                throw new Error("Could not start the demo sign-in session. Enable session storage and try again.");
            }
            throw error;
        }
        return student;
    }

    async function registerStudent(details) {
        if (demoMode) {
            return registerDemoStudent(details);
        }
        const result = await request("/api/auth/register", {
            method: "POST",
            body: JSON.stringify(details)
        });
        return result.student;
    }

    async function authenticateStudent(email, password) {
        if (demoMode) {
            return authenticateDemoStudent(email, password);
        }
        const result = await request("/api/auth/login", {
            method: "POST",
            body: JSON.stringify({ email: email, password: password })
        });
        return result.student;
    }

    async function getCurrentStudent() {
        if (demoMode) {
            try {
                const saved = window.sessionStorage.getItem(sessionKey);
                return saved ? JSON.parse(saved) : null;
            } catch (error) {
                if (error instanceof SyntaxError || error instanceof DOMException) {
                    throw new Error("The demo sign-in session could not be read. Sign in again.");
                }
                throw error;
            }
        }
        try {
            const result = await request("/api/auth/me", { method: "GET" });
            return result.student;
        } catch (error) {
            if (error.status === 401) {
                return null;
            }
            throw error;
        }
    }

    async function logout() {
        if (demoMode) {
            window.sessionStorage.removeItem(sessionKey);
            return;
        }
        await request("/api/auth/logout", { method: "POST" });
    }

    function request(path, options) {
        if (window.location.protocol === "file:") {
            return Promise.reject(new Error(
                "This page was opened as a file and cannot reach the real authentication backend. " +
                "Use the clearly labeled browser-local demo mode or start the project server."
            ));
        }
        return fetch(path, {
            ...options,
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json",
                ...(options && options.headers)
            }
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
                throw error;
            }
            return result;
        }).catch(function (error) {
            if (error instanceof TypeError) {
                throw new Error("The server is not reachable. Start the backend or open the browser-local demo mode.");
            }
            throw error;
        });
    }

    async function getMyRequests() {
        if (demoMode) {
            return [];
        }
        const result = await request("/api/requests/mine", { method: "GET" });
        return result.requests;
    }

    function forgotPassword(email) {
        return request("/api/auth/forgot-password", { method: "POST", body: JSON.stringify({ email: email }) });
    }

    function resetPassword(token, password) {
        return request("/api/auth/reset-password", { method: "POST", body: JSON.stringify({ token: token, password: password }) });
    }

    function resendVerification() {
        return request("/api/auth/resend-verification", { method: "POST" });
    }

    function verifyEmailCode(code) {
        return request("/api/auth/verify-code", { method: "POST", body: JSON.stringify({ code: code }) });
    }

    window.ERSAuth = {
        getMyRequests: getMyRequests,
        forgotPassword: forgotPassword,
        resetPassword: resetPassword,
        resendVerification: resendVerification,
        verifyEmailCode: verifyEmailCode,
        registerStudent: registerStudent,
        authenticateStudent: authenticateStudent,
        getCurrentStudent: getCurrentStudent,
        logout: logout,
        isDemoMode: function () {
            return demoMode;
        }
    };
})();
