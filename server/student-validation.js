function validateStudentDetails(details) {
  if (!details || typeof details !== "object" || Array.isArray(details)) {
    return "Enter valid student details.";
  }

  const { fullName, studentId, email, mobile, course, semester, password } = details;

  if (typeof fullName !== "string" || fullName.trim().length < 2 || fullName.trim().length > 100) {
    return "Enter your full name (2 to 100 characters).";
  }
  if (typeof studentId !== "string" || !studentId.trim() || studentId.trim().length > 40) {
    return "Enter a valid student ID (up to 40 characters).";
  }
  if (typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return "Enter a valid email address.";
  }
  if (typeof mobile !== "string" || !/^\d{10}$/.test(mobile.trim())) {
    return "Enter a valid 10-digit mobile number.";
  }
  if (typeof course !== "string" || !course.trim() || course.trim().length > 100) {
    return "Select a valid course.";
  }
  if (!Number.isInteger(Number(semester)) || Number(semester) < 1 || Number(semester) > 8) {
    return "Select a valid semester.";
  }
  if (typeof password !== "string" || password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    return "Your password must be at least 8 characters and no more than 72 bytes.";
  }

  return null;
}

module.exports = { validateStudentDetails };
