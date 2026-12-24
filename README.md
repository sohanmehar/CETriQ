# CETriQ

**MHT-CET College Predictor & CAP Counselling Suite** — a full-stack monorepo combining a React 19 frontend, an Express 5 / MongoDB backend, and a Python ETL data pipeline for Maharashtra CAP cutoff PDFs and college metadata.

---

## Repository Structure

```text
CETriQ/
├── cet-frontend/              # React 19, Vite 8, Tailwind CSS 4
├── cet-backend/               # Node.js, Express 5, Mongoose / MongoDB
├── data-pipeline/
│   ├── requirements.txt       # Python ETL dependencies
│   ├── scripts/
│   │   ├── extract_excel.py   # Parse colleges.xlsx -> output/colleges.json
│   │   ├── extract_pdf.py     # Parse CAP PDF -> output/raw_pdf_extracted.json
│   │   ├── merge_data.py      # Normalize -> output/branches.json & cutoffs.json
│   │   └── mongo_import.py    # Idempotent bulk upsert + index setup to MongoDB
│   ├── data/                  # Local raw PDFs & Excel (gitignored)
│   └── output/                # Local generated JSON datasets (gitignored)
├── docs/
│   ├── architecture.md
│   └── api.md
├── .env.example
└── .gitignore
```

> **Note:** Raw datasets (`data-pipeline/data/`) and generated outputs (`data-pipeline/output/`) are gitignored. Verify redistribution permissions before committing any third-party CAP dataset.

---

## Quick Start

### 1. Environment Variables
Copy values from [`.env.example`](.env.example) into:
- `cet-backend/.env` (MongoDB URI, JWT secret, Google OAuth, SMTP, `ALLOWED_ORIGINS`, optional `TRUST_PROXY=1`)
- `cet-frontend/.env` (`VITE_API_URL`, `VITE_GOOGLE_CLIENT_ID`)
- Root `.env` or `data-pipeline/.env` (`MONGO_URI` for `mongo_import.py`)

Never commit `.env` files or secrets.

### 2. Backend
```bash
cd cet-backend
npm install
npm test        # Runs automated security & transaction tests (node:test)
npm run dev     # Development server (port 5000 by default)
```

Provision the first admin account safely via CLI (no hardcoded credentials):
```powershell
$env:ADMIN_EMAIL="admin@yourdomain.com"
$env:ADMIN_PASSWORD="UseAStrongPassword123!"
$env:ADMIN_NAME="CETriQ Admin"
node scripts/createAdmin.js
```

### 3. Frontend
```bash
cd cet-frontend
npm install
npm run lint    # ESLint
npm run build   # Production build -> dist/
npm run dev     # Vite dev server
```

### 4. Data Pipeline (Python)
```bash
cd data-pipeline
pip install -r requirements.txt
python scripts/extract_excel.py
python scripts/extract_pdf.py
python scripts/merge_data.py
python scripts/mongo_import.py
```

All scripts resolve `data/` and `output/` relative to `data-pipeline/`, so they can be run from any working directory.

---

## Documentation
- [Architecture Overview](docs/architecture.md)
- [API Reference](docs/api.md)
