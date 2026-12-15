document.addEventListener("DOMContentLoaded", () => {
  const menuToggle = document.getElementById("menuToggle");
  const navLinks = document.getElementById("navLinks");
  const searchInput = document.getElementById("noticeSearch");
  const courseFilter = document.getElementById("courseFilter");
  const noticeRows = document.getElementById("noticeRows");

  if (menuToggle && navLinks) {
    menuToggle.addEventListener("click", () => {
      const isOpen = navLinks.classList.toggle("open");
      menuToggle.setAttribute("aria-expanded", String(isOpen));
      menuToggle.setAttribute("aria-label", isOpen ? "Close navigation menu" : "Open navigation menu");
    });
    navLinks.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        navLinks.classList.remove("open");
        menuToggle.setAttribute("aria-expanded", "false");
        menuToggle.setAttribute("aria-label", "Open navigation menu");
      });
    });
  }

  // Search and filter only the clearly labelled demo notices.
  if (noticeRows) {
    const filterNotices = () => {
      const rows = Array.from(noticeRows.querySelectorAll("tr[data-course]"));
      const query = (searchInput?.value || "").trim().toLowerCase();
      const selectedCourse = (courseFilter?.value || "all").toLowerCase();
      let visibleCount = 0;

      rows.forEach((row) => {
        const textMatches = row.textContent.toLowerCase().includes(query);
        const courseMatches = selectedCourse === "all" ||
          (row.dataset.course || "").toLowerCase() === selectedCourse;
        const visible = textMatches && courseMatches;
        row.hidden = !visible;
        if (visible) visibleCount++;
      });

      noticeRows.querySelector(".no-results")?.remove();
      if (visibleCount === 0) {
        const emptyRow = document.createElement("tr");
        emptyRow.className = "no-results";
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.textContent = "No matching notices. Try another search or course.";
        emptyRow.appendChild(cell);
        noticeRows.appendChild(emptyRow);
      }
      const resultsStatus = document.getElementById("noticeResults");
      if (resultsStatus) {
        resultsStatus.textContent = visibleCount === 1
          ? "1 notice found."
          : `${visibleCount} notices found.`;
      }
    };
    searchInput?.addEventListener("input", filterNotices);
    courseFilter?.addEventListener("change", filterNotices);

    // Notices are managed by the exam cell in the admin dashboard and loaded from the database.
    const courseKeys = Object.fromEntries(Array.from(courseFilter?.options || [])
      .map((option) => [option.textContent.trim().toLowerCase(), option.value]));
    const formatDate = (value) => new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
    fetch("/api/notices", { credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("unavailable"))))
      .then(({ notices }) => {
        if (!Array.isArray(notices) || notices.length === 0) return;
        noticeRows.replaceChildren();
        notices.forEach((notice) => {
          const row = document.createElement("tr");
          row.dataset.course = courseKeys[notice.course.toLowerCase()] || notice.course.toLowerCase().replace(/[^a-z0-9]+/g, "-");
          const course = document.createElement("td");
          const strong = document.createElement("strong");
          strong.textContent = notice.course;
          course.appendChild(strong);
          if (notice.isOpen) {
            const badge = document.createElement("span");
            badge.className = "notice-open";
            badge.textContent = " · Open now";
            course.appendChild(badge);
          }
          const semester = document.createElement("td");
          semester.textContent = notice.semester;
          const start = document.createElement("td");
          start.textContent = formatDate(notice.startDate);
          const end = document.createElement("td");
          end.textContent = formatDate(notice.lastDate);
          const action = document.createElement("td");
          const link = document.createElement("a");
          link.className = "table-action";
          link.href = `sample-revaluation-notice.html?id=${encodeURIComponent(notice.id)}`;
          link.textContent = "View / download notice ↗";
          action.appendChild(link);
          row.append(course, semester, start, end, action);
          noticeRows.appendChild(row);
        });
        filterNotices();
      })
      .catch(() => { /* keep the notices already in the page */ });
  }

  document.getElementById("currentYear").textContent = new Date().getFullYear();

  // Keep the plus/minus indicator accessible on FAQ items.
  document.querySelectorAll(".faq-list details").forEach((item) => {
    item.addEventListener("toggle", () => {
      const marker = item.querySelector("summary span");
      if (marker) marker.textContent = item.open ? "−" : "+";
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && menuToggle && navLinks?.classList.contains("open")) {
        navLinks.classList.remove("open");
        menuToggle.setAttribute("aria-expanded", "false");
        menuToggle.setAttribute("aria-label", "Open navigation menu");
        menuToggle.focus();
      }
    });
  });
});
// ==============================
// SIGNED-IN STUDENT ON THE HOME PAGE
// The Login button becomes the student's photo / initial, and a panel shows
// the status of every application. Visitors who are not signed in see the normal page.
// ==============================
document.addEventListener("DOMContentLoaded", async () => {
  const getJson = async (path) => {
    const response = await fetch(path, { credentials: "same-origin" });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  };

  let student = null;
  try {
    student = (await getJson("/api/auth/me")).student;
  } catch (error) {
    return; // not signed in
  }
  if (!student) return;

  const firstName = student.fullName.trim().split(/\s+/)[0];
  const makeAvatar = (className) => {
    const avatar = document.createElement("span");
    avatar.className = className;
    avatar.setAttribute("aria-hidden", "true");
    if (student.photoUrl) {
      const img = document.createElement("img");
      img.src = student.photoUrl;
      img.alt = "";
      avatar.appendChild(img);
    } else {
      avatar.textContent = firstName.charAt(0).toUpperCase();
    }
    return avatar;
  };
  const setLink = (id, href, html) => {
    const link = document.getElementById(id);
    if (!link) return;
    link.href = href;
    if (html !== undefined) link.innerHTML = html;
  };

  // Navigation: Login → profile picture and name
  const navLogin = document.getElementById("navLogin");
  if (navLogin) {
    navLogin.href = "student-dashboard.html";
    navLogin.classList.add("nav-profile");
    navLogin.setAttribute("aria-label", "My dashboard (" + student.fullName + ")");
    const name = document.createElement("span");
    name.className = "nav-profile-name";
    name.textContent = firstName;
    navLogin.replaceChildren(makeAvatar("nav-avatar"), name);
  }

  // Buttons that pointed to the login page now open the student's pages
  setLink("heroPrimary", "student-dashboard.html", 'My dashboard <span aria-hidden="true">→</span>');
  setLink("heroSecondary", "apply.html", "Apply for revaluation");
  setLink("quickApply", "apply.html");
  setLink("quickTrack", "student-dashboard.html");
  const trackArrow = document.getElementById("quickTrackArrow");
  if (trackArrow) trackArrow.textContent = "Open my dashboard ↗";
  setLink("contactPortal", "student-dashboard.html", 'My dashboard <span aria-hidden="true">→</span>');
  setLink("closingLogin", "student-dashboard.html", 'Go to my dashboard <span aria-hidden="true">→</span>');

  // "My account" panel
  const panel = document.getElementById("my-status");
  if (!panel) return;
  document.getElementById("myAvatar").replaceWith(makeAvatar("my-avatar"));
  document.getElementById("myStatusTitle").textContent = "Welcome back, " + firstName;
  document.getElementById("myVerify").hidden = !student.verificationRequired;
  panel.hidden = false;

  document.getElementById("mySignOut").addEventListener("click", async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    } finally {
      window.location.reload();
    }
  });

  const statusInfo = {
    payment_pending: ["Payment pending", "pending", "Fee not paid yet — pay to submit your application."],
    pending_review: ["Awaiting review", "pending", "Fee paid. Waiting for the exam cell to verify your documents."],
    in_review: ["In review", "review", "An examiner is re-checking your answer paper."],
    awaiting_moderation: ["Awaiting moderation", "moderation", "A second examiner is confirming the change in marks."],
    completed: ["Result declared", "completed", "Your revised marks are available on your dashboard."],
    rejected: ["Rejected", "rejected", "See the remark from the exam cell on your dashboard."],
    withdrawn: ["Withdrawn", "withdrawn", "You withdrew this application."]
  };

  try {
    const { requests } = await getJson("/api/requests/mine");
    const grid = document.getElementById("myAppGrid");
    grid.replaceChildren();
    document.getElementById("myEmpty").hidden = requests.length > 0;

    const active = requests.filter((r) => ["payment_pending", "pending_review", "in_review", "awaiting_moderation"].includes(r.status)).length;
    const declared = requests.filter((r) => r.status === "completed").length;
    document.getElementById("myStatusSummary").textContent = requests.length
      ? `${requests.length} application${requests.length === 1 ? "" : "s"} · ${active} in progress · ${declared} result${declared === 1 ? "" : "s"} declared`
      : "No applications yet.";

    requests.forEach((request) => {
      const a = request.application;
      const [label, tone, note] = statusInfo[request.status] || [request.status, "pending", ""];
      const card = document.createElement("a");
      card.className = "my-app-card";
      card.href = request.status === "payment_pending"
        ? "payment.html?ref=" + encodeURIComponent(a.applicationReference)
        : "student-dashboard.html?ref=" + encodeURIComponent(a.applicationReference);

      const top = document.createElement("div");
      top.className = "my-app-top";
      const subject = document.createElement("strong");
      subject.textContent = a.subject + (a.paperCode && a.paperCode !== "Not provided" ? " (" + a.paperCode + ")" : "");
      const badge = document.createElement("span");
      badge.className = "my-badge my-badge-" + tone;
      badge.textContent = label;
      top.append(subject, badge);

      const ref = document.createElement("span");
      ref.className = "my-app-ref";
      ref.textContent = a.applicationReference + " · " + a.examSession;
      const text = document.createElement("p");
      text.textContent = note;
      const more = document.createElement("span");
      more.className = "my-app-more";
      more.textContent = request.status === "payment_pending" ? "Pay now ↗" : "View details ↗";
      card.append(top, ref, text, more);
      grid.appendChild(card);
    });
  } catch (error) {
    document.getElementById("myStatusSummary").textContent = "Your applications could not be loaded right now.";
  }

  // How many revaluation notices are open right now
  try {
    const { notices } = await getJson("/api/notices");
    const open = (notices || []).filter((notice) => notice.isOpen).length;
    const link = document.getElementById("myNoticeLink");
    link.textContent = open
      ? `📢 ${open} revaluation notice${open === 1 ? " is" : "s are"} open now — check the dates below before applying.`
      : "📢 No revaluation notice is open right now — see the notice board for upcoming dates.";
    link.hidden = false;
  } catch (error) {
    /* notice count is optional */
  }
});

// ==============================
// FEEDBACK FORM
// ==============================
document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("feedbackForm");
  if (!form) return;
  const messageBox = document.getElementById("feedbackMessageBox");
  const text = document.getElementById("feedbackMessage");
  const count = document.getElementById("feedbackCount");
  const ratingText = document.getElementById("ratingText");
  const ratingWords = { 1: "Very poor", 2: "Poor", 3: "Average", 4: "Good", 5: "Excellent" };

  const show = (message, isError) => {
    messageBox.textContent = message;
    messageBox.classList.toggle("error", Boolean(isError));
  };

  form.querySelectorAll('input[name="rating"]').forEach((star) => {
    star.addEventListener("change", () => { ratingText.textContent = `${star.value} / 5 — ${ratingWords[star.value]}`; });
  });
  text.addEventListener("input", () => { count.textContent = `${text.value.length} / 1000`; });
  // clear an old error as soon as the student changes something
  form.addEventListener("input", () => { if (messageBox.classList.contains("error")) show(""); });
  form.addEventListener("change", () => { if (messageBox.classList.contains("error")) show(""); });

  // A signed-in student does not need to type their name and email
  fetch("/api/auth/me", { credentials: "same-origin" })
    .then((response) => (response.ok ? response.json() : null))
    .then((result) => {
      if (!result || !result.student) return;
      document.getElementById("feedbackName").value = result.student.fullName;
      document.getElementById("feedbackEmail").value = result.student.email;
    })
    .catch(() => {});

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const rating = form.querySelector('input[name="rating"]:checked');
    const category = document.getElementById("feedbackCategory").value;
    const message = text.value.trim();
    if (!rating) return show("Please choose a star rating.", true);
    if (!category) return show("Please choose what your feedback is about.", true);
    if (message.length < 10) return show("Please write at least 10 characters.", true);

    const button = document.getElementById("feedbackSubmit");
    button.disabled = true;
    show("Sending…");
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rating: Number(rating.value),
          category,
          message,
          name: document.getElementById("feedbackName").value.trim(),
          email: document.getElementById("feedbackEmail").value.trim(),
          website: document.getElementById("feedbackWebsite").value
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Your feedback could not be sent. Please try again.");
      show(result.message);
      rating.checked = false;
      ratingText.textContent = "Choose a rating";
      document.getElementById("feedbackCategory").value = "";
      text.value = "";
      count.textContent = "0 / 1000";
    } catch (error) {
      show(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
});
