# CETriQ API Reference

Base URL: `VITE_API_URL` (e.g., `http://localhost:5000`)

All protected endpoints require:
```http
Authorization: Bearer <jwt_token>
```

---

## Health

### `GET /api/health`
Public. Returns `{ status: "ok", dbState: <number> }`.

---

## Authentication (`/api/auth`)

Rate limits: `20 req / 15 min` on register/login/google; `10 req / 10 min` on verify-otp.

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Creates a `student` account (ignores any `role` field) and sends a 6-digit OTP via SMTP. |
| `POST` | `/api/auth/verify-otp` | Public | Verifies 6-digit OTP (constant-time comparison), marks account verified, returns JWT + sanitized user. |
| `POST` | `/api/auth/login` | Public | Authenticates verified `student` or `admin` by email/password, returns JWT + sanitized user. |
| `POST` | `/api/auth/google` | Public | Verifies Google ID token (`email_verified` required). New accounts are always `'student'`. |
| `PUT` | `/api/auth/onboard-profile` | JWT | Updates authenticated user's `mobileNumber`, `district`, `percentile` (`0–100`), `category`. Never modifies `role`. |

---

## Predictor & Reference Data (`/api`)

Global API rate limit: `300 req / 15 min`.

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/districts` | Public | Distinct sorted cities/districts from `colleges`. |
| `GET` | `/api/branches` | Public | Distinct sorted branch names from `branches`. |
| `GET` | `/api/categories` | Public | Distinct sorted seat categories from `cutoffs`. |
| `GET` | `/api/colleges-directory` | Public | Master college directory with associated branches. |
| `POST` | `/api/predict` | Public | Aggregates cutoffs matching `percentile` (`0–100`), `category`, optional `city[]` and `branch[]`. |
| `POST` | `/api/predict/simulate-mock` | Public | Simulates CAP allotment over `preferences[]` (max `300`). |

---

## Student Preferences (`/api/preferences`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/preferences` | JWT | Returns the authenticated user's saved preference choices. |
| `POST` | `/api/preferences/sync` | JWT | Validates and persists up to `300` sanitized preference choices. |

---

## Administration (`/api/admin`)

Protected by `auth` **and** `requireAdmin` (database-backed role check on every request).

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/admin/colleges/add` | JWT + Admin | Atomically upserts `colleges`, `branches`, and round-wise `cutoffs` (`1–4`, percentile `0–100`) inside a MongoDB transaction. Reuses existing `branchCode` when a matching branch name exists for the college. |
