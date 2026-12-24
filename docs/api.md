# CETriQ API Reference

Base URL: `VITE_API_URL` (defaults to `http://localhost:5000` in development via `cet-frontend/src/config/api.js`)

Protected endpoints require:
```http
Authorization: Bearer <jwt_token>
```

Global API rate limit: `300 req / 15 min` per IP (baseline applied to `/api`). Unknown `/api/*` routes return `404 { success: false, message: "API endpoint not found." }`. JSON parse failures return `400`.

---

## Health (`cet-backend/server.js`)

| Method | Path | Auth / Role | Request | Response Summary |
|---|---|---|---|---|
| `GET` | `/api/health` | Public | None | `200 { status: "ok", dbState: <0-3> }` |

---

## Authentication (`/api/auth` — `cet-backend/routes/auth.js`)

Rate limits: `20 req / 15 min` on `/register`, `/login`, `/google`; `10 req / 10 min` on `/verify-otp`. All user objects returned are stripped of `password`, `otpCode`, and `otpExpires`.

| Method | Path | Auth / Role | Request Body | Response Summary |
|---|---|---|---|---|
| `POST` | `/api/auth/register` | Public | `{ name, email, password }` (`password`: 6–128 chars; any `role` field is ignored) | `201 { success: true, message }` (creates unverified `'student'` & emails 6-digit OTP; `502` if SMTP fails in production; `400` on validation error or duplicate email) |
| `POST` | `/api/auth/verify-otp` | Public | `{ email, otp }` (6-digit numeric string) | `200 { success: true, token, user }` (constant-time OTP check, sets `isVerified: true`, signs 7-day `HS256` JWT; `400` if invalid/expired) |
| `POST` | `/api/auth/login` | Public | `{ email, password }` | `200 { success: true, token, user }` (works for verified `'student'` and `'admin'` accounts; `403` if unverified; `400` on invalid credentials or Google-only account) |
| `POST` | `/api/auth/google` | Public | `{ idToken }` (Google OAuth ID token) | `200 { success: true, token, user }` (requires `email_verified: true`; new accounts always created as `'student'`; `400` on rejected token) |
| `PUT` | `/api/auth/onboard-profile` | JWT (`student` / `admin`) | `{ mobileNumber?, district, percentile, category }` (`mobileNumber`: 10 digits if provided; `percentile`: `0–100`) | `200 { success: true, message, user }` (updates profile for `req.user.id` and sets `isOnboarded: true`; never modifies `role`; `401` unauthenticated, `404` missing user) |

---

## Predictor & Reference Data (`/api` — `cet-backend/routes/predictor.js`)

| Method | Path | Auth / Role | Request Body | Response Summary |
|---|---|---|---|---|
| `GET` | `/api/districts` | Public | None | `200 { success: true, data: string[] }` (distinct sorted cities/districts from `colleges`) |
| `GET` | `/api/branches` | Public | None | `200 { success: true, data: string[] }` (distinct sorted `branchName` values from `branches`) |
| `GET` | `/api/categories` | Public | None | `200 { success: true, data: string[] }` (distinct sorted uppercase seat categories from `cutoffs`) |
| `GET` | `/api/colleges-directory` | Public | None | `200 { success: true, data: CollegeDirectoryItem[] }` (sorted master list with `collegeCode`, `collegeName`, `city`, `status`, `tierLabel`, `branches[]`) |
| `POST` | `/api/predict` | Public | `{ percentile, category, branch?, city? }` (`percentile`: `0–100`; `branch`/`city`: optional string arrays, `"ALL"` ignored) | `200 { success: true, data: PredictionResult[] }` (up to `250` aggregated results classified as `MATCH` / `SAFE` / `REACH` with `matchScore`, `cutoffPercentile`, and round-wise `rounds[]`; `400` on invalid input) |
| `POST` | `/api/predict/simulate-mock` | Public | `{ percentile, category, preferences }` (`percentile`: `0–100`; `preferences`: array up to `300` items with `collegeCode`, optional `branchCode`) | `200 { success: true, allocated: boolean, data: Allotment \| null }` (`400` on invalid input or >300 preferences) |

---

## Student Preferences (`/api/preferences` — `cet-backend/routes/preference.js`)

| Method | Path | Auth / Role | Request Body | Response Summary |
|---|---|---|---|---|
| `GET` | `/api/preferences` | JWT (`student` / `admin`) | None | `200 { success: true, data: Choice[] }` (authenticated user's saved choices; `[]` if none) |
| `POST` | `/api/preferences/sync` | JWT (`student` / `admin`) | `{ choices: Choice[] }` (max `300`; each requires string `collegeCode`, `collegeName`, `branchCode`, `branchName`; optional `city`, `status`, `recommendationType`) | `200 { success: true, message }` (sanitizes & persists choices for `req.user.id`; `400` on invalid schema or >300 items) |

---

## Administration (`/api/admin` — `cet-backend/routes/admin.js`)

All routes under `/api/admin` are guarded by `router.use(auth, requireAdmin)`. `requireAdmin` re-queries MongoDB for the user's current `role` on every request.

| Method | Path | Auth / Role | Request Body | Response Summary |
|---|---|---|---|---|
| `POST` | `/api/admin/colleges/add` | JWT + Admin | `{ collegeCode, collegeName, branchName, city, branchCode?, status?, tierLabel?, category?, year?, rounds? }` (`collegeCode`: 4–6 digits; `rounds`: optional array of `{ round: 1–4, percentile: 0–100 }`) | `200 { success: true, message, data: { collegeCode, branchCode, roundsSaved } }` (atomic MongoDB transaction upserting `colleges`, `branches`, and `cutoffs`; reuses existing `branchCode` when branch name matches for the college; `401` unauth, `403` non-admin, `400` invalid payload, `500` aborted transaction) |
