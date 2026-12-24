# CETriQ Architecture

## Overview

CETriQ consists of three decoupled layers:

```text
CAP PDFs & colleges.xlsx
        │
        ▼
  data-pipeline/ (Python)
  extract_excel.py / extract_pdf.py / merge_data.py / mongo_import.py
        │
        ▼
  MongoDB Atlas (colleges, branches, cutoffs, users, preferences)
        │
        ▼
  cet-backend/ (Express 5 API + JWT Auth + RBAC + Transactions)
        │
        ▼
  cet-frontend/ (React 19 + Vite 8 + Tailwind CSS 4)
```

## Security Design

- **Authentication:** `HS256` JWT tokens (`expiresIn: 7d`) verified by `middleware/auth.js`. Legacy tokens with only `{ id }` remain compatible.
- **Role-Based Access Control (RBAC):** `User.role` defaults to `'student'` (`enum: ['student', 'admin']`). `middleware/adminAuth.js` re-queries MongoDB on every admin request so role revocations take effect immediately.
- **Admin Provisioning:** No public admin signup endpoint exists. Use `cet-backend/scripts/createAdmin.js` with environment variables.
- **Atomicity:** `POST /api/admin/colleges/add` runs inside a MongoDB session transaction (`session.withTransaction(...)`), passing `{ session }` to every read/write and always ending the session in `finally`.
- **Rate Limiting:** In-memory sliding-window limiter (`middleware/rateLimit.js`) with bounded `maxKeys` eviction (`10,000`). Set `TRUST_PROXY=1` when deployed behind a single reverse proxy (Render/Nginx). For multi-instance horizontal scaling, replace with Redis-backed `express-rate-limit`.
- **Input Validation & Sanitization:** Shared helpers in `utils/validators.js` enforce strict types, bounds, regex escaping (`escapeRegex`), and strip sensitive fields (`password`, `otpCode`, `otpExpires`) from all responses.
- **CORS & Headers:** Configured via `ALLOWED_ORIGINS` env var; baseline headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) applied globally.

## Frontend Code Splitting

`src/App.jsx` lazy-loads all page routes (`Login`, `StudentDashboard`, `PredictorEngine`, `AdminDashboard`) via `React.lazy()` + `<Suspense>`. Dynamic imports for `jspdf` and `recharts` inside `PredictorEngine.jsx` can further reduce the predictor chunk.
