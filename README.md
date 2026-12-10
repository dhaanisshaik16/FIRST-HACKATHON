# Lost & Found Detective

An Intelligent, Explainable Lost and Found Recovery Platform built for rapid deployment on Google Cloud Run.

---

## Problem Statement

On college campuses, transit hubs, and workplaces, lost and found processes rely on scattered notice boards, unsearchable chat groups, or manual spreadsheets. Owners struggle to spot matching found items, finders worry about handing items to the wrong person, and administrators lack a transparent, privacy-safe verification workflow.

## Proposed Solution

**Lost & Found Detective** provides a lightweight, responsive SaaS-style web application that compares lost-item and found-item reports using a deterministic, explainable 100-point scoring engine, extracts image colour distributions directly in the browser via the HTML5 Canvas API, coordinates four rule-based software agents, and enforces human-confirmed private ownership verification before any item is marked recovered.

---

## Features

- **Landing Page & Live Statistics**: Dynamic counters (Lost Reports, Found Reports, Potential Matches, Recovered Items) pulled directly from IndexedDB.
- **Lost & Found Intake Forms**: Mandatory field validation, JPG/PNG/WebP upload (max 2 MB), instant image preview, live Canvas colour analysis, and private distinctive characteristics/contact protection.
- **Explainable Smart Matching Engine (100 Points)**:
  - Category similarity (20 pts)
  - Description keyword similarity (25 pts)
  - Browser Canvas image colour distribution similarity (20 pts)
  - Location similarity — Haversine GPS proximity when valid coordinates exist, or location-name token overlap without inventing coordinates (20 pts)
  - Date & time similarity (15 pts)
- **Rule-Based 4-Agent Orchestrator**:
  - **Matching Agent**: Evaluates new reports against opposite-type records and explains matching reasons and warnings.
  - **Verification Agent**: Manages private claim answers and requires explicit human confirmation.
  - **Notification Agent**: Generates in-app match, claim, and recovery alerts with unread tracking.
  - **Recovery Coordinator**: Guides handoff milestones and marks items `Recovered` only after human confirmation.
- **Location Intelligence**: Side-by-side comparison of reported locations with honest GPS vs. name-only indicators.
- **Built-In Rule-Based Recovery Assistant**: Interactive Q&A guide for reporting, matching, claiming, verification, and recovery (clearly identified as a rule-based helper, not an external AI).
- **Admin Dashboard**: KPI summary, private claim verification queue, report status management, and demonstration data controls.

---

## Technology Stack

- **Frontend**: HTML5, CSS3, Vanilla JavaScript (ES6+), Browser Canvas API, IndexedDB, `localStorage` (UI preferences only)
- **Backend**: Python 3.12, Flask, Gunicorn
- **Container & Cloud**: Docker, Google Cloud Run (`asia-south1`)
- **External Paid APIs**: None required (zero paid AI keys or third-party services)

---

## System Architecture

```text
Browser (SPA)
 ├── index.html + style.css        -> Responsive Navy/White SaaS UI
 ├── script.js                     -> UI Controller, XSS Escaping, Validation
 ├── database.js                   -> IndexedDB (Reports, Images, Claims, Logs) + Demo Data
 ├── matching.js                   -> Canvas Colour Extractor & 100-pt Scoring Engine
 ├── agents.js                     -> Agent Orchestrator (Matching, Verification, Notification, Recovery)
 └── assistant.js                  -> Built-in Rule-Based Recovery Assistant
        │
        ▼ (Static serving + /health + /api/admin/*)
Flask + Gunicorn (app.py)
 └── Docker Container -> Google Cloud Run (0.0.0.0:$PORT)
```

---

## Matching Algorithm

Every `(Lost, Found)` pair is scored out of **100 points**:

| Signal | Max Weight | Method |
| --- | --- | --- |
| Category Similarity | 20 pts | Exact match (20), related category (10), mismatch (0) |
| Description Keywords | 25 pts | Stop-word filtered Jaccard + coverage blend on name & public description |
| Image Colour Similarity | 20 pts | Browser Canvas `64x64` 12-bin RGB/luminance histogram intersection + average RGB closeness (falls back to declared colour label up to 14 pts if a photo is missing) |
| Location Similarity | 20 pts | Haversine distance when both reports have valid coordinates; otherwise normalized location-name token overlap (never invents GPS) |
| Date & Time Similarity | 15 pts | Chronological alignment between lost and found timestamps (flags timeline anomalies) |

**Score Bands (Illustrative Similarity Only):**
- `80–100`: Strong potential match
- `60–79`: Possible match
- `Below 60`: Low similarity

> **Important:** Scores indicate similarity only—never confirmed identity or ownership.

---

## Agentic Workflow

All four agents in `agents.js` are **deterministic JavaScript rule engines** coordinated by `AgentOrchestrator`:

1. **Matching Agent**: Scans reports and produces explainable breakdown scores, reasons, and warnings.
2. **Verification Agent**: Locks claims to `Pending`, compares claimant private answers against private clues as an advisory hint, and blocks auto-release.
3. **Notification Agent**: Dispatches alerts to IndexedDB for matches, claims, and recovery updates.
4. **Recovery Coordinator**: Tracks `Awaiting Verification` -> `Ready for Handoff` -> `Handoff Scheduled` -> `Recovered` (requiring human confirmation).

---

## Project Structure

```text
lost-found-detective/
├── app.py
├── assistant.js
├── agents.js
├── database.js
├── Dockerfile
├── index.html
├── matching.js
├── README.md
├── requirements.txt
├── script.js
├── style.css
├── .gitignore
└── assets/
    └── logo.svg
```

---

## Installation & Local Execution

### 1. Navigate to the project directory
```bash
cd lost-found-detective
```

### 2. Create a virtual environment and install dependencies
```bash
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
```

### 3. Run locally with Flask
```bash
python app.py
```
Open `http://127.0.0.1:8080` in your browser.

*(Optional)* To enforce a server-side administrator passcode locally:
```bash
# Windows PowerShell:
$env:ADMIN_PASSCODE="your-secret-passcode"
python app.py
```

---

## GitHub Preparation (Single `main` Branch, Under 10 MB)

```bash
cd lost-found-detective
git init -b main
git status
# Verify repository size is well under 10 MB and no .venv/node_modules are tracked
git add .
git commit -m "Initial commit: Lost & Found Detective platform"
git remote add origin https://github.com/<your-username>/lost-found-detective.git
git push -u origin main
```

Verify you have only one branch (`main`) and your public clone URL ends with `.git`:
```bash
git branch -a
```

---

## Google Cloud Run Deployment (`asia-south1`)

Ensure the [Google Cloud CLI](https://cloud.google.com/sdk/docs/install) is installed and authenticated:

```bash
gcloud auth login
gcloud config set project YOUR_GCP_PROJECT_ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
```

Deploy directly from source in `lost-found-detective/`:

```bash
gcloud run deploy lost-found-detective \
  --source . \
  --region asia-south1 \
  --platform managed \
  --allow-unauthenticated
```

*(Optional)* Set an environment-configured admin passcode in Cloud Run:
```bash
gcloud run services update lost-found-detective \
  --region asia-south1 \
  --set-env-vars ADMIN_PASSCODE="your-strong-passcode"
```

After deployment, verify the printed service URL and check `https://<YOUR-SERVICE-URL>/health`.

---

## Limitations

- **Browser-Local Storage**: Reports, claims, notifications, and uploaded images are stored in the user's browser IndexedDB. Data does not synchronize across different devices or browsers.
- **Cloud Run Statelessness**: Cloud Run containers have an ephemeral filesystem and do not persist server-side user databases.
- **Colour vs. Object Recognition**: Image matching analyzes Canvas RGB colour distributions, not semantic object recognition.
- **Rule-Based Agents**: Agents and the Recovery Assistant operate on deterministic rules rather than generative AI.

## Future Enhancements

- Optional shared backend database (e.g., Cloud Firestore / PostgreSQL) with authenticated user accounts for cross-device sync.
- Email/SMS notifications upon verified claims.
- Interactive campus map integration when verified coordinates are provided.
- Multi-language UI support and QR code lost-and-found desk intake tags.
