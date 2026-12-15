document.addEventListener("DOMContentLoaded", async () => {

    const fallbackNotices = [
      { course: "B.Sc. IT", semester: "Sem 4", start: "15 Aug 2026", end: "22 Aug 2026" },
      { course: "B.Com", semester: "Sem 6", start: "18 Aug 2026", end: "25 Aug 2026" },
      { course: "BA", semester: "Sem 2", start: "20 Aug 2026", end: "27 Aug 2026" },
      { course: "B.Sc. CS", semester: "Sem 5", start: "22 Aug 2026", end: "29 Aug 2026" },
      { course: "MBA", semester: "Sem 1", start: "25 Aug 2026", end: "01 Sep 2026" },
      { course: "M.Com", semester: "Sem 3", start: "27 Aug 2026", end: "03 Sep 2026" },
      { course: "B.Tech", semester: "Sem 2", start: "01 Sep 2026", end: "08 Sep 2026" },
      { course: "BCA", semester: "Sem 6", start: "03 Sep 2026", end: "10 Sep 2026" },
      { course: "MCA", semester: "Sem 4", start: "05 Sep 2026", end: "12 Sep 2026" },
      { course: "BBA", semester: "Sem 5", start: "08 Sep 2026", end: "15 Sep 2026" },
      { course: "M.Sc.", semester: "Sem 1", start: "10 Sep 2026", end: "17 Sep 2026" },
      { course: "Ph.D.", semester: "Sem 3", start: "12 Sep 2026", end: "19 Sep 2026" },
      { course: "B.Sc. IT", semester: "Sem 5", start: "14 Sep 2026", end: "21 Sep 2026" },
      { course: "B.Com", semester: "Sem 4", start: "16 Sep 2026", end: "23 Sep 2026" },
      { course: "BA", semester: "Sem 6", start: "18 Sep 2026", end: "25 Sep 2026" },
      { course: "B.Sc. CS", semester: "Sem 2", start: "20 Sep 2026", end: "27 Sep 2026" },
      { course: "MBA", semester: "Sem 3", start: "22 Sep 2026", end: "29 Sep 2026" }
    ];
    const courseSelect = document.getElementById("courseSelect");
    let notices = fallbackNotices;
    const params = new URLSearchParams(window.location.search);
    const formatDate = (value) => new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));

    try {
      const response = await fetch("/api/notices", { credentials: "same-origin" });
      if (response.ok) {
        const body = await response.json();
        if (Array.isArray(body.notices) && body.notices.length) {
          notices = body.notices.map((notice) => ({
            id: notice.id,
            course: notice.course,
            semester: notice.semester,
            start: formatDate(notice.startDate),
            end: formatDate(notice.lastDate)
          }));
        }
      }
    } catch (error) { /* use the built-in list */ }

    notices.forEach((notice, index) => {
      const option = document.createElement("option");
      option.value = String(index);
      option.textContent = `${notice.course} — ${notice.semester}`;
      courseSelect.appendChild(option);
    });

    const byId = notices.findIndex((notice) => notice.id && notice.id === params.get("id"));
    const requestedNotice = byId >= 0 ? byId : Number(params.get("notice"));
    courseSelect.value = Number.isInteger(requestedNotice) && requestedNotice >= 0 && requestedNotice < notices.length
      ? String(requestedNotice)
      : "0";

    function updateNotice() {
      const notice = notices[Number(courseSelect.value)];
      document.getElementById("courseName").textContent = notice.course;
      document.getElementById("semester").textContent = notice.semester;
      document.getElementById("startDate").textContent = notice.start;
      document.getElementById("endDate").textContent = notice.end;
      const deadline = new Date(`${notice.end} 23:59:59 UTC`);
      document.getElementById("dateStatus").textContent = deadline < new Date()
        ? "Passed — historical sample date"
        : "Sample date — verify with the official college notice";
    }

    courseSelect.addEventListener("change", updateNotice);
    updateNotice();
    document.getElementById("printNotice").addEventListener("click", () => window.print());
    document.getElementById("downloadNotice").addEventListener("click", () => {
      const notice = notices[Number(courseSelect.value)];
      const escapeHtml = (value) => value.replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      })[character]);
      const course = escapeHtml(notice.course);
      const semester = escapeHtml(notice.semester);
      const start = escapeHtml(notice.start);
      const end = escapeHtml(notice.end);
      const deadline = new Date(`${notice.end} 23:59:59 UTC`);
      const dateStatus = deadline < new Date()
        ? "Passed — historical sample date"
        : "Sample date — verify with the official college notice";
      const content = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Sample Revaluation Notice — ${course} ${semester}</title>
  <style>
    body{max-width:760px;margin:36px auto;padding:24px;color:#20242c;font:16px/1.65 Arial,sans-serif}
    .banner,.warning{color:#a32020;text-align:center;font-weight:bold}
    .banner{border:3px solid #a32020;padding:12px;font-size:20px}
    .warning{margin-top:44px;border-top:1px solid #bbb;padding-top:14px}
    .demo{background:#fff5dd;padding:12px}
    header{text-align:center;margin:28px 0}
    .dates{background:#f4f5f8;padding:14px 20px}
    .signatures{display:grid;grid-template-columns:1fr 1fr;gap:36px;margin-top:90px}
    .signature{border-top:1px solid #333;padding-top:12px;text-align:center}
    .principal{grid-column:2}
    @media print{body{margin:0 auto;padding:0}}
  </style>
</head>
<body>
  <p class="banner">FICTIONAL SAMPLE — NOT AN OFFICIAL NOTICE</p>
  <p class="demo"><strong>For project demonstration only.</strong> This mock notice is not issued or approved by any college or examination authority.</p>
  <header><h1>[Sample College Name]</h1><p>[College address — placeholder]</p><p>Examination Cell</p></header>
  <hr>
  <h2 style="text-align:center">Examination Revaluation — Sample Notice</h2>
  <p><strong>Notice reference:</strong> DEMO-REVAL-001<br><strong>Sample generated:</strong> 25 Oct 2026</p>
  <p><strong>To:</strong> Students of ${course}</p>
  <p>Students who wish to request revaluation of their examination answer papers may apply according to the institution's approved rules and verified schedule.</p>
  <ol><li>Confirm that your course, semester, examination session, and subject are eligible.</li><li>Submit the application using the official process and provide only the required information.</li><li>Complete any applicable fee or document requirements using institution-approved channels.</li><li>Keep your acknowledgement and check status through the official student portal.</li></ol>
  <div class="dates"><p><strong>Semester:</strong> ${semester}</p><p><strong>Application opens:</strong> ${start}</p><p><strong>Application deadline:</strong> ${end}</p><p><strong>Date status:</strong> ${escapeHtml(dateStatus)}</p><p><strong>Application instructions:</strong> Refer to the current official college notice.</p><p><strong>Contact:</strong> [College Examination Cell — placeholder]</p></div>
  <p>These sample dates are copied from the website's demo notice table and do not confirm an official application window. Refer to the current official institutional notice for authoritative information.</p>
  <div class="signatures"><div class="signature"><strong>Faculty In-charge, Examinations</strong><br>Signature: __________________________</div><div class="signature principal"><strong>Principal</strong><br>Signature / approval: __________________</div></div>
  <p class="warning">DEMONSTRATION DOCUMENT ONLY · NO REAL SIGNATURES · NOT VALID FOR OFFICIAL USE</p>
</body>
</html>`;
      const file = new Blob([content], { type: "text/html;charset=utf-8" });
      const downloadUrl = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = `sample-revaluation-${notice.course.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${notice.semester.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.html`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(downloadUrl);
    });

});
