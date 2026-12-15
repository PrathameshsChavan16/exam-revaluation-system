# Exam Revaluation System (ERS)

A full-stack web application that digitises the exam revaluation process. Students apply and pay online, faculty reviewers submit revised marks, and administrators manage the whole workflow from one dashboard.

Built as an academic Computer Science project at Maharshi Dayanand College, University of Mumbai.

## Highlights

- Three roles with separate access: **student**, **faculty (staff)** and **administrator**
- Complete application lifecycle: apply, pay, review, approve or reject, publish result
- Secure authentication with email verification and password reset
- Online fee payment through Razorpay, with an automatic demo mode when no keys are set
- Automated tests for validation logic and the API

## Features

### Students
- Registration with email verification (link or 6-digit code), login and password reset
- Profile photo upload
- Revaluation application with supporting document upload
- Fee payment through Razorpay
- Live status tracking, with the option to withdraw an application
- Notices and deadline announcements, and a feedback form

### Faculty (reviewers)
- Separate staff login and password change
- Dashboard of assigned requests
- Submission of revised marks

### Administrators
- Review, approve, reject (with refund) or reassign applications
- Create and manage staff accounts
- Upload official results (CSV) so applications can be checked against real marks
- Publish, edit and delete notices; manage student feedback
- Reminder emails for overdue reviews

## Tech Stack

| Layer | Technologies |
|-------|--------------|
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js, Express.js |
| Database | MongoDB with Mongoose |
| Security | bcryptjs, JSON Web Tokens, Helmet, express-rate-limit |
| Other libraries | multer (uploads), nodemailer (email), dotenv |
| Payments | Razorpay (demo mode available) |
| Testing | Node.js built-in test runner |

## Security

- Passwords hashed with bcrypt; sessions handled with JWT
- Helmet security headers
- Rate limiting on login, registration, password reset, email verification and applications
- Input validation on student and request data
- Role-based route protection for staff and admin endpoints
- All secrets kept in environment variables, never in the code

## Getting Started

**Requirements:** Node.js 18 or later and a running MongoDB instance (local or MongoDB Atlas).

1. **Clone the repository**
   ```bash
   git clone https://github.com/PrathameshsChavan16/exam-revaluation-system.git
   cd exam-revaluation-system
   ```
2. **Install dependencies**
   ```bash
   npm install
   ```
3. **Create your environment file**
   ```bash
   cp .env.example .env
   ```
   Set `MONGODB_URI` and a long random `JWT_SECRET`. Email (SMTP) and Razorpay settings are optional: without them, emails print to the console and payments run in demo mode.
4. **Start the server**
   ```bash
   npm start
   ```
5. Open `http://127.0.0.1:3000` in your browser.

On the first start the app creates demo admin and staff accounts and some sample requests (`SEED_SAMPLE_REQUESTS=true`). Their passwords come from `ADMIN_PASSWORD` and `STAFF_PASSWORD` in `.env`. Change them before any real deployment.

## API Overview

| Area | Endpoints |
|------|-----------|
| Student auth | `/api/auth/register`, `/login`, `/verify-email`, `/verify-code`, `/forgot-password`, `/reset-password`, `/me`, `/photo` |
| Staff auth | `/api/staff/login`, `/me`, `/change-password` |
| Applications | `/api/requests` (create, list), `/api/requests/mine`, `/api/requests/:reference/withdraw` |
| Review workflow | `/api/requests/:reference/approve`, `/reject`, `/reassign`, `/result` |
| Payments | `/api/payments/:reference/order`, `/verify`, `/demo` |
| Admin | `/api/admin/staff`, `/api/admin/results`, `/api/admin/notices`, `/api/admin/feedback` |
| Public | `/api/notices`, `/api/feedback`, `/api/config`, `/api/health` |

## Run the Tests

The integration tests run against a separate MongoDB test database.

```bash
npm test
```

## Project Structure

```
├── server.js          # Express app and API routes
├── server/            # Config, models, validation, mailer, payments, seed data
├── public/            # Frontend pages, styles and scripts
├── test/              # Unit and integration tests
└── .env.example       # Template for environment variables
```

## Screenshots

Add screenshots of the landing page, student dashboard and admin dashboard in a `screenshots/` folder and link them here.

## Author

**Prathamesh Chavan**, B.Sc. Computer Science, University of Mumbai

## License

Released under the [MIT License](LICENSE).
