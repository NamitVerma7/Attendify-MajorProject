# Attendify — Smart Library & Study Room Management System

A commercial-grade multi-tenant SaaS platform for managing libraries and quiet study rooms. Built with Vanilla ES6+ HTML/CSS/JS, Node.js, Express, MongoDB Atlas, Socket.IO, `qrcode`, `html5-qrcode`, `PDFKit`, `ExcelJS`, `Nodemailer`, and `node-cron`.

---

## Core Capabilities

- **Multi-Role RBAC & Library Isolation**:
  - **Super Admin** (`/super-admin/dashboard.html`): Multi-library provisioning, activation/deactivation, Library Admin creation/suspension, platform metrics, and Audit Logs.
  - **Library Admin** (`/admin/*`): Library-isolated student approvals & CRUD, Static & 15-second Dynamic QR Attendance, live check-in monitoring with audited manual checkout correction, Rooms & Visual Seat Layouts, Membership Plans, Manual Cash/UPI Billing & Invoices, Automated Due-Date Reminders, 6-Chart Analytics, PDF/Excel Reports, and AI Attendance Insights.
  - **Student** (`/student/*`): Registration with optional photo upload, `html5-qrcode` camera attendance scanner, Monthly Attendance Calendar, Fee & Receipt PDF downloads, Assigned Seat & Membership view, Private To-Do List, Attendance-Synced Study Goals, Real-time Notifications, and AI Study Assistant.

- **Security Architecture**:
  - `bcrypt` password hashing (cost 12) and `tokenVersion`-backed JWT revocation on logout & password reset
  - Cryptographically signed Static & 15-second Dynamic QR tokens (`LD1.<type>.<nonce>.<hmac>`), `timingSafeEqual` signature checks, SHA-256 hash-only storage, server-time expiry validation, and per-student replay prevention
  - Partial unique database indexes preventing duplicate active check-in sessions and duplicate seat assignments
  - Helmet CSP headers, strict CORS allowlist, `express-validator` input validation, rate limiting (`apiLimiter`, `authLimiter`, `qrLimiter`), and `AuditLog` tracking

---

## Prerequisites

- **Node.js** `>= 20.0.0` (tested on `v26.8.1`)
- **npm** `>= 10.0.0`
- **MongoDB Atlas** cluster (or local MongoDB `v7+` / `v8+`)

---

## Installation & Local Setup

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

#### Environment Variables Reference

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | `development`, `test`, or `production` |
| `PORT` | Yes | `5000` | HTTP server port |
| `APP_URL` | Yes | `http://localhost:5000` | Backend base URL |
| `FRONTEND_URL` | Yes | `http://localhost:5000` | Frontend origin used in QR & password reset links |
| `MONGODB_URI` | Yes | — | MongoDB Atlas SRV URI or local `mongodb://` URI |
| `ALLOW_BOOT_WITHOUT_DB` | No | `false` | Set `true` only if booting without DB for static checks |
| `JWT_SECRET` | Yes | — | Long random 64+ char secret for JWT signing |
| `JWT_EXPIRES_IN` | No | `7d` | JWT access token lifetime |
| `QR_HMAC_SECRET` | Yes | — | Strong random secret for QR HMAC-SHA256 signatures |
| `DYNAMIC_QR_TTL_SECONDS` | No | `15` | Dynamic QR expiration window in seconds |
| `CORS_ORIGINS` | Yes | `http://localhost:5000` | Comma-separated allowed browser origins |
| `RATE_LIMIT_WINDOW_MS` | No | `900000` | API rate limit window in ms |
| `RATE_LIMIT_MAX` | No | `300` | Max requests per IP per window |
| `QR_RATE_LIMIT_MAX` | No | `30` | Max QR scans per IP per minute |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | No | — | Optional Nodemailer SMTP credentials for email reminders & resets |
| `EMAIL_FROM` | No | `Attendify Library <no-reply@attendify.app>` | Sender header for outbound emails |
| `AI_PROVIDER` | No | `gemini` | `gemini` or `openai` (server-side only; falls back cleanly if unset) |
| `AI_API_KEY` | No | `""` | External LLM API key (never exposed to frontend) |
| `AI_MODEL` | No | `gemini-2.5-flash` | LLM model identifier |
| `MAX_FILE_SIZE_MB` | No | `5` | Max profile photo upload size |
| `UPLOAD_DIR` | No | `backend/uploads` | Local directory for uploaded profile images |

### 3. MongoDB Atlas Setup
1. Create a free or dedicated cluster in **MongoDB Atlas**.
2. Create a database user with read/write permissions (`readWriteAnyDatabase` or scoped to your DB).
3. Under **Network Access**, add your development IP (or `0.0.0.0/0` only if deploying to dynamic-IP PaaS with strong auth & TLS).
4. Copy the SRV connection string into `MONGODB_URI` in `.env`.

### 4. Seed Initial Accounts & Sample Branch
```bash
npm run seed
```
Default seeded accounts (override via `SEED_SUPER_ADMIN_EMAIL`, `SEED_SUPER_ADMIN_PASSWORD`, `SEED_LIBRARY_ADMIN_EMAIL`, `SEED_LIBRARY_ADMIN_PASSWORD`):
- **Super Admin**: `superadmin@attendify.app` / `SuperAdmin@123`
- **Library Admin**: `admin@attendify.app` / `LibraryAdmin@123`
- **Default Branch / Room / Plan**: `Attendify Central Study Hall` (`ATTEND-CENTRAL`), `Main Quiet Hall` (`HALL-A`), `Monthly Full-Day`

### 5. Run the Server
```bash
# Development (auto-reload)
npm run dev

# Production
npm start
```
Open `http://localhost:5000` in your browser.

---

## Testing

Run the full automated integration & end-to-end suite (requires local `mongod` binary in `PATH`):
```bash
npm test
```
Suites included in `backend/tests/`:
- `phase1.test.js`: Health, API manifest, centralized error handling, static frontend asset delivery
- `phase2.auth.test.js`: Registration (pending vs auto-approve), photo upload, bcrypt hashing, JWT logout revocation, password reset, RBAC, and library isolation
- `phase3.qr.test.js`: Membership validation, Static QR, 15s Dynamic QR rotation/expiry/replay prevention, check-in/out, admin checkout audit correction
- `phase4.billing.test.js`: Server-validated invoices, Cash/UPI payments, overpayment blocks, PDF receipts, Excel exports, automated due-date reminders, revenue analytics
- `phase5.features.test.js`: Bulk seats & capacity checks, seat reassignment, private student to-dos & attendance-synced study goals, tenant-isolated announcements, calendar, and PDF/Excel report exports
- `phase6.e2e.test.js`: Full end-to-end SaaS workflow, unauthenticated access blocks, AI student assistant, and AI admin attendance insights
- `studentAdminAssignment.test.js`: Admin joining codes, registration QR, student-to-admin isolation, and immutable `adminId` protection

---

## Production Deployment Checklist

1. **Secrets**: Generate strong random 64-character values for `JWT_SECRET`, `JWT_REFRESH_SECRET`, and `QR_HMAC_SECRET`. Never commit `.env`.
2. **Environment**: Set `NODE_ENV=production` and `ALLOW_BOOT_WITHOUT_DB=false`.
3. **HTTPS & Proxy**: Deploy behind a TLS-terminating reverse proxy (Nginx, Caddy, Render, or Railway) and set `APP_URL`, `FRONTEND_URL`, and `CORS_ORIGINS` to your exact `https://` domain. `app.set('trust proxy', 1)` is already enabled for accurate rate-limiting behind proxies.
4. **Camera QR Scanning**: Browsers require HTTPS (or `localhost`) for `navigator.mediaDevices.getUserMedia` used by `html5-qrcode`. Ensure production traffic uses HTTPS.
5. **Process Management**: Run `node backend/server.js` under a process manager (e.g., `pm2 start backend/server.js --name attendify`) or container runtime with `SIGTERM` graceful shutdown support.
6. **File Uploads**: For multi-instance or ephemeral container platforms, mount persistent storage on `UPLOAD_DIR` (`backend/uploads`) or swap `uploadMiddleware.js` storage to S3/Cloud Storage.
