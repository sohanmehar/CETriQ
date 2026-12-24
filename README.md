# CETriQ

**CETriQ** is a full-stack MHT-CET counselling, cutoff analytics, and CAP (Centralized Admission Process) choice-form simulation platform. It combines a responsive React 19 web interface, a hardened Express 5 + MongoDB Atlas API with role-based access control, and a Python ETL pipeline for ingesting multi-year Maharashtra CAP cutoff PDFs and college metadata.

---

## Key Features

### Student Features
- **Percentile-Based College Predictor** — Filter colleges and branches by MHT-CET percentile, seat category (`GOPENS`, `OBC`, `SC`, `ST`, `EWS`, `TFWS`, etc.), preferred districts, and specializations.
- **SAFE / MATCH / REACH Classification** — Color-coded probability badges and match-score ranking across rounds 1–4.
- **Historical Cutoff Trend Graphs** — Interactive Recharts line charts visualizing round-wise cutoff progression per institute and branch.
- **CAP Preference Choice-Form Simulator** — Build, reorder, and cloud-sync an isolated preference list in MongoDB Atlas (up to 300 choices).
- **Mock Allotment Engine** — Run CAP allocation iterations against your ordered preference list using real cutoff records.
- **Document Scrutiny Checklist** — Quota-aware interactive verification checklist (Common, OBC/VJ/NT/SBC, EWS, SC/ST, TFWS, PWD, Defence) with progress tracking.
- **PDF Option-Form Export** — One-click formatted CAP preference list export powered by jsPDF & AutoTable.
- **Authentication & Onboarding** — Email/password registration with 6-digit OTP verification, Google Sign-In (`@react-oauth/google`), and guided profile onboarding.

### Admin Features
- **Role-Based Admin Portal** — Server-verified `admin` access (`middleware/adminAuth.js` re-checks MongoDB on every request).
- **DTE Manual Ingestion Hub** — Add/update college metadata, branches, and round-wise cutoffs (Rounds 1–4) atomically inside a MongoDB transaction (`POST /api/admin/colleges/add`).
- **Live Scrutiny Queue UI** — Admin workspace layout prepared for student profile and document claim audits.
- **Cluster Overview & System Logs** — Dashboard layout displaying key operational counters and integration status.

### Planned AI Features
- **Predictive Allocation Suggestions** — ML-assisted choice-list ordering using historical cutoff variance and seat-matrix trends.
- **OCR Document Verification** — Automated extraction and validation of uploaded domicile, caste validity, NCL, and scorecard documents.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend (`cet-frontend/`)** | React 19, Vite 8, Tailwind CSS 4, React Router 7, Axios, Framer Motion, Recharts, Lucide React, jsPDF, `@react-oauth/google` |
| **Backend (`cet-backend/`)** | Node.js (CommonJS), Express 5, Mongoose 9, JWT (`HS256`), bcryptjs, `google-auth-library`, Nodemailer, CORS, custom rate limiter |
| **Database** | MongoDB Atlas (replica set supporting multi-document transactions) |
| **Data Pipeline (`data-pipeline/`)** | Python, pandas, openpyxl, PyMuPDF (`fitz`), tqdm, pymongo, python-dotenv |

---

## Project Structure

```text
CETriQ/
├── cet-frontend/                  # React 19 + Vite 8 web application
│   ├── index.html
│   ├── vercel.json                # SPA rewrite rules for Vercel
│   ├── vite.config.js
│   ├── eslint.config.js
│   ├── package.json
│   └── src/
│       ├── config/api.js          # Centralized VITE_API_URL export
│       ├── pages/
│       │   ├── Login.jsx          # Student login/signup/OTP, Google OAuth, Admin login
│       │   ├── student/
│       │   │   ├── PredictorEngine.jsx
│       │   │   └── StudentDashboard.jsx
│       │   └── admin/
│       │       └── AdminDashboard.jsx
│       ├── App.jsx                # Route definitions & role-based route guards
│       ├── main.jsx               # GoogleOAuthProvider entry point
│       └── index.css              # Tailwind CSS entry
├── cet-backend/                   # Express 5 + MongoDB REST API
│   ├── server.js                  # App setup, DNS SRV fix, CORS, security headers, rate limits
│   ├── package.json
│   ├── middleware/
│   │   ├── auth.js                # HS256 JWT verification
│   │   ├── adminAuth.js           # DB-backed admin role check
│   │   └── rateLimit.js           # Sliding-window in-memory rate limiter
│   ├── models/
│   │   ├── User.js                # Student/admin schema with role enum
│   │   └── Preference.js          # Per-user CAP preference list schema
│   ├── routes/
│   │   ├── auth.js                # Register, OTP verify, login, Google OAuth, onboarding
│   │   ├── predictor.js           # Districts, branches, categories, directory, predict, mock sim
│   │   ├── preference.js          # Cloud preference get/sync
│   │   └── admin.js               # Atomic transactional college/branch/cutoff upsert
│   ├── scripts/
│   │   └── createAdmin.js         # Safe CLI script to provision the first admin account
│   ├── tests/
│   │   ├── security.test.js       # 28 auth, RBAC, validator, rate-limit & HTTP tests
│   │   └── adminTransaction.test.js # 4 mocked-session MongoDB transaction tests
│   └── utils/
│       ├── sendEmail.js           # Nodemailer SMTP OTP dispatcher
│       └── validators.js          # Input validation, regex escaping & user sanitization
├── data-pipeline/                 # Python ETL pipeline (raw data & outputs gitignored)
│   ├── requirements.txt
│   ├── scripts/
│   │   ├── extract_excel.py       # colleges.xlsx -> output/colleges.json
│   │   ├── extract_pdf.py         # CAP PDF -> output/raw_pdf_extracted.json
│   │   ├── merge_data.py          # Normalize -> output/branches.json & cutoffs.json
│   │   └── mongo_import.py        # Index creation + idempotent multi-year bulk upsert
│   ├── data/                      # Local CAP PDFs & Excel source (gitignored)
│   └── output/                    # Local generated JSON datasets (gitignored)
├── docs/
│   ├── architecture.md
│   └── api.md
├── .gitignore
└── README.md
```

> **Note:** `data-pipeline/data/` and `data-pipeline/output/` are excluded via `.gitignore`. Verify redistribution permissions before committing raw datasets.

---

## Architecture & Data Flow

```text
CAP PDFs & colleges.xlsx
        │
        ▼
  data-pipeline/scripts/ (Python ETL)
  extract_excel.py  →  colleges.json
  extract_pdf.py    →  raw_pdf_extracted.json  →  merge_data.py  →  branches.json + cutoffs.json
        │
        ▼  mongo_import.py (idempotent bulk upserts — preserves previous years)
  MongoDB Atlas (colleges, branches, cutoffs, users, preferences)
        │
        ▼  Express 5 API (DNS SRV override, CORS allowlist, JWT + RBAC, transactions)
  cet-backend/
        │
        ▼  HTTPS JSON via centralized VITE_API_URL (src/config/api.js)
  cet-frontend/ (React 19 SPA on Vercel)
```

- **Non-destructive multi-year ingestion:** `mongo_import.py` uses `UpdateOne(..., upsert=True)` keyed by `(collegeCode, branchCode, year, round, category)` instead of dropping collections, preserving historical years across imports.
- **DNS SRV handling:** `cet-backend/server.js` configures `dns.setServers(['8.8.8.8', '1.1.1.1'])` for reliable `mongodb+srv://` resolution.
- **Dynamic API URL:** `cet-frontend/src/config/api.js` exports `API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'`.

---

## Environment Variables

> Never commit real `.env` files, API keys, passwords, or database URIs.

### Backend (`cet-backend/.env`)

| Variable | Required | Description |
|---|---|---|
| `PORT` | Optional | Server port (defaults to `5000`; auto-injected by Render) |
| `NODE_ENV` | Yes (prod) | Set to `production` in deployed environments |
| `MONGO_URI` | Yes | MongoDB Atlas connection string (include database name) |
| `JWT_SECRET` | Yes | Long random string used to sign `HS256` JWTs |
| `GOOGLE_CLIENT_ID` | Yes | Google OAuth 2.0 Web Client ID (must match frontend) |
| `EMAIL_HOST` | Yes | SMTP host (e.g., `smtp-relay.brevo.com`) |
| `EMAIL_PORT` | Yes | SMTP port (`587` TLS or `465` SSL) |
| `EMAIL_USER` | Yes | SMTP authentication username (also used as default `From:` address) |
| `EMAIL_PASS` | Yes | SMTP password / API key |
| `ALLOWED_ORIGINS` | Recommended | Comma-separated frontend origins for CORS (e.g., `https://your-app.vercel.app`) |
| `TRUST_PROXY` | Recommended | Set to `1` behind a single reverse proxy (Render/Nginx) so rate limiting tracks real client IPs |

### Frontend (`cet-frontend/.env`)

| Variable | Required | Description |
|---|---|---|
| `VITE_API_URL` | Yes | Base URL of the backend API (no trailing slash) |
| `VITE_GOOGLE_CLIENT_ID` | Yes | Google OAuth 2.0 Web Client ID (must match backend) |

### Data Pipeline (root `.env` or `data-pipeline/.env`)

| Variable | Required | Description |
|---|---|---|
| `MONGO_URI` | Yes | MongoDB Atlas connection string used by `mongo_import.py` |

---

## Local Setup Guide

### 1. Backend
```bash
cd cet-backend
npm install
npm test        # Runs 32 automated security & mocked transaction tests
npm start       # Starts Express server on http://localhost:5000
```

### 2. Frontend
```bash
cd cet-frontend
npm install
npm run lint    # Runs ESLint
npm run build   # Verifies production bundle
npm run dev     # Starts Vite dev server on http://localhost:5173
```

### 3. Data Pipeline (Python)
```bash
cd data-pipeline
pip install -r requirements.txt
python scripts/extract_excel.py
python scripts/extract_pdf.py
python scripts/merge_data.py
python scripts/mongo_import.py
```

### 4. Provision the First Admin Account
No public admin registration route exists. Create or promote the first admin locally via CLI:
```powershell
cd cet-backend
$env:ADMIN_EMAIL="admin@yourdomain.com"
$env:ADMIN_PASSWORD="UseAStrongPassword123!"
$env:ADMIN_NAME="CETriQ Admin"
node scripts/createAdmin.js
```

---

## Deployment Guide

### Backend on Render
1. Create a **New Web Service** connected to this repository.
2. **Root Directory:** `cet-backend`
3. **Build Command:** `npm install`
4. **Start Command:** `npm start`
5. **Health Check Path:** `/api/health`
6. Add all backend environment variables (`NODE_ENV=production`, `TRUST_PROXY=1`, `MONGO_URI`, `JWT_SECRET`, `GOOGLE_CLIENT_ID`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`, `ALLOWED_ORIGINS`).

### Frontend on Vercel
1. Import this repository in Vercel.
2. **Root Directory:** `cet-frontend`
3. **Framework Preset:** Vite
4. **Build Command:** `npm run build`
5. **Output Directory:** `dist`
6. Set environment variables:
   - `VITE_API_URL=https://<your-render-service>.onrender.com`
   - `VITE_GOOGLE_CLIENT_ID=<your-google-oauth-client-id>`
7. In **Google Cloud Console → Credentials → Authorized JavaScript origins**, add:
   - `https://<your-vercel-app>.vercel.app`
   - `http://localhost:5173` (for local development)
8. Update `ALLOWED_ORIGINS` on Render to include `https://<your-vercel-app>.vercel.app` and redeploy.

---

## API Routes Summary

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | Public | Health check (`{ status, dbState }`) |
| `POST` | `/api/auth/register` | Public | Create student account & send 6-digit OTP |
| `POST` | `/api/auth/verify-otp` | Public | Verify OTP (constant-time) & issue JWT |
| `POST` | `/api/auth/login` | Public | Email/password login for verified students & admins |
| `POST` | `/api/auth/google` | Public | Google OAuth ID token login / student signup |
| `PUT` | `/api/auth/onboard-profile` | JWT | Save mobile, district, percentile, and category |
| `GET` | `/api/districts` | Public | Distinct sorted cities/districts |
| `GET` | `/api/branches` | Public | Distinct sorted branch names |
| `GET` | `/api/categories` | Public | Distinct sorted seat categories |
| `GET` | `/api/colleges-directory` | Public | Master college & branch directory |
| `POST` | `/api/predict` | Public | Aggregate matching cutoffs (`SAFE` / `MATCH` / `REACH`) |
| `POST` | `/api/predict/simulate-mock` | Public | Run CAP mock allotment over ordered preferences |
| `GET` | `/api/preferences` | JWT | Fetch authenticated user's saved preferences |
| `POST` | `/api/preferences/sync` | JWT | Validate & save up to 300 preference choices |
| `POST` | `/api/admin/colleges/add` | JWT + Admin | Atomically upsert college, branch & cutoffs (MongoDB transaction) |

---

## Documentation
- [Architecture Overview](docs/architecture.md)
- [API Reference](docs/api.md)
