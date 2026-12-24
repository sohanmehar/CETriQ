# CETriQ Architecture

## System Overview

CETriQ is a three-layer full-stack monorepo consisting of a React SPA frontend, a hardened Express 5 REST API backend, and a Python ETL data pipeline backed by MongoDB Atlas.

```text
CAP PDFs & colleges.xlsx
        │
        ▼
  data-pipeline/ (Python ETL)
  extract_pdf.py / extract_excel.py → merge_data.py → mongo_import.py
        │  (idempotent multi-year bulk upserts)
        ▼
  MongoDB Atlas (`cetriq` database)
  collections: colleges, branches, cutoffs, users, preferences
        │
        ▼  Express 5 API + DNS SRV override + CORS + JWT/RBAC + Transactions
  cet-backend/ (deployed on Render)
        │
        ▼  HTTPS JSON via VITE_API_URL (src/config/api.js)
  cet-frontend/ (React 19 + Vite 8 + Tailwind CSS 4, deployed on Vercel)
```

---

## Component Responsibilities

### 1. Frontend (`cet-frontend/` — Vercel)
- **Framework:** React 19, Vite 8, Tailwind CSS 4, React Router 7.
- **API Configuration:** Centralized named/default export `API_URL` in `cet-frontend/src/config/api.js`, reading `import.meta.env.VITE_API_URL` (falls back to `http://localhost:5000` locally).
- **Google OAuth:** Wrapped in `GoogleOAuthProvider` inside `src/main.jsx` using `import.meta.env.VITE_GOOGLE_CLIENT_ID`. `Login.jsx` uses `@react-oauth/google` popup flow (`width="320"`).
- **Routing & Code Splitting:** `src/App.jsx` lazy-loads all page routes (`Login`, `StudentDashboard`, `PredictorEngine`, `AdminDashboard`) via `React.lazy()` + `<Suspense>`. `vercel.json` rewrites all routes to `/index.html` for SPA navigation.
- **Route Guards:** `ProtectedRoute` requires a stored JWT and user object; `AdminProtectedRoute` additionally requires `user.role === 'admin'`. Backend remains the true enforcement authority.

### 2. Backend (`cet-backend/` — Render)
- **Framework:** Node.js (CommonJS), Express 5, Mongoose 9.
- **DNS SRV Resolution:** `server.js` configures `dns.setServers(['8.8.8.8', '1.1.1.1'])` for reliable `mongodb+srv://` Atlas lookups.
- **CORS:** Parses comma-separated `ALLOWED_ORIGINS` from environment variables (`.split(',').map((o) => o.trim()).filter(Boolean)`).
- **Security Headers & Limits:** Sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and limits JSON body parsing to `1mb`.
- **Health Endpoint:** `GET /api/health` reports `{ status: "ok", dbState }` for Render health checks.

### 3. Database (MongoDB Atlas — `cetriq`)
- **`users` (`models/User.js`):** Student and admin accounts (`email` unique, `googleId` unique/sparse, `role` enum `['student', 'admin']` defaulting to `'student'`, OTP verification fields, profile & MHT-CET metrics).
- **`preferences` (`models/Preference.js`):** One isolated CAP option-form choice list per user (`userId` unique ObjectId ref to `User`).
- **`colleges` (native collection):** Unique index on `collegeCode` (zero-padded 5-digit string).
- **`branches` (native collection):** Unique compound index on `(collegeCode, branchCode)`.
- **`cutoffs` (native collection):** Compound index on `(category, percentile desc, round)` supporting multi-year records without dropping historical data.

### 4. Data Pipeline (`data-pipeline/` — Python)
- `scripts/extract_excel.py` — parses `data/colleges.xlsx` → `output/colleges.json`.
- `scripts/extract_pdf.py` — parses CAP PDFs from `data/` → `output/raw_pdf_extracted.json`.
- `scripts/merge_data.py` — normalizes raw extracted records → `output/branches.json` and `output/cutoffs.json`.
- `scripts/mongo_import.py` — ensures production indexes and performs non-destructive bulk upserts (`UpdateOne(..., upsert=True)`) keyed by `(collegeCode, branchCode, year, round, category)` so previous years are preserved.
- Paths resolve relative to `data-pipeline/` via `pathlib.Path(__file__).resolve().parent.parent`. Raw `data/` and `output/` folders are gitignored.

---

## Security Design

- **Authentication:** `HS256` JWT tokens (`expiresIn: 7d`) verified by `middleware/auth.js`. Legacy tokens containing only `{ id }` remain compatible.
- **Role-Based Access Control (RBAC):** `middleware/adminAuth.js` (`requireAdmin`) re-queries MongoDB for the user's current `role` on every `/api/admin/*` request so revocations take effect immediately. Public registration and Google OAuth always assign `role: 'student'`.
- **Admin Provisioning:** No public admin signup endpoint exists. Use the one-time CLI script `cet-backend/scripts/createAdmin.js` with `MONGO_URI`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (min 10 chars), and optional `ADMIN_NAME`.
- **Transactional Atomicity:** `POST /api/admin/colleges/add` executes all operations inside `session.withTransaction(...)`, passing `{ session }` to every read/write and always ending the session in `finally`.
- **Rate Limiting:** In-memory sliding-window limiter (`middleware/rateLimit.js`) with bounded `maxKeys` eviction (`10,000`). Limits: `300 / 15m` global `/api`, `20 / 15m` auth endpoints, `10 / 10m` OTP verification. Set `TRUST_PROXY=1` on Render so `req.ip` reflects real client IPs. For multi-instance horizontal scaling, swap to a Redis-backed limiter.
- **Input Validation & Sanitization:** Shared helpers in `utils/validators.js` enforce strict types, numeric bounds, regex escaping (`escapeRegex`), and strip `password`, `otpCode`, and `otpExpires` from all API responses.
- **Email OTP:** Dispatched via Nodemailer (`utils/sendEmail.js`) using `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, and `EMAIL_PASS`, with constant-time `crypto.timingSafeEqual` verification.

---

## Environment Variable References

- **Backend (`cet-backend/.env`):** `PORT`, `NODE_ENV`, `MONGO_URI`, `JWT_SECRET`, `GOOGLE_CLIENT_ID`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`, `ALLOWED_ORIGINS`, `TRUST_PROXY`.
- **Frontend (`cet-frontend/.env`):** `VITE_API_URL`, `VITE_GOOGLE_CLIENT_ID`.
- **Data Pipeline (root `.env` or `data-pipeline/.env`):** `MONGO_URI`.
