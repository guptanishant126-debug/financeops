# Finance Ops Guardian

**AI-Powered Human-in-the-Loop (HITL) Finance Operations Agent**  
*AI Agents Hackathon – Theme 10: Human-in-the-Loop & Safe Agents*

---

## Problem Statement

Accounts-payable teams process hundreds of vendor invoices and payment requests every week. Manual processing is slow and error-prone, yet naive AI automation introduces severe financial risks: fraudulent or duplicate invoices, unauthorized bank-detail changes, incorrect line-item totals, budget overruns, prompt-injection attacks hidden inside vendor documents, and unauthorized payment approvals.

## Solution Description

**Finance Ops Guardian** pairs **Google ADK for JavaScript (`@google/adk`)** and **Gemini** with a **deterministic server-side Risk Engine**, **Separation-of-Duties RBAC**, **persistent PostgreSQL-backed human approval gates**, **live SSE execution tracing**, **STOP / Global Kill Switch / Compensating Undo**, and a **SHA-256 hash-chained audit log**. The AI agent plans and verifies operations, while the backend deterministically enforces risk thresholds and human authorization before any simulated ledger mutation can execute.

*(All payments are simulated ledger entries in PostgreSQL—no real money is ever moved.)*

---

## Technology Stack

- **AI & Agents**: Official `@google/adk` (`LlmAgent`, `Runner`, `FunctionTool`, `InMemorySessionService`, `Gemini`), Google Gemini API (`GEMINI_API_KEY`)
- **Backend**: Node.js, Express.js, TypeScript, Zod, `pg`, JWT, BCrypt, Helmet, CORS, Express Rate Limit, Server-Sent Events (SSE)
- **Database**: Supabase PostgreSQL (11 tables + SQL migrations + seed script + append-only `audit_log` trigger)
- **Frontend**: React 18, Vite, TypeScript, Tailwind CSS, React Router, Axios, Recharts, Lucide React, React Hot Toast
- **Testing**: Vitest, Supertest, React Testing Library
- **Deployment**: Supabase (PostgreSQL) · Render (Express API) · Vercel (React SPA)

---

## Project Architecture

```mermaid
flowchart TB
    User[Requester / Approver / Admin] -->|HTTPS + JWT + SSE| Frontend[React + Vite UI<br/>Vercel]
    Frontend -->|REST + EventSource| Backend[Express + TypeScript API<br/>Render]
    Backend --> RBAC[JWT + RBAC + Separation of Duties]
    Backend --> Orchestrator[Persistent Workflow Orchestrator]
    Orchestrator --> ADK[Google ADK Agents<br/>Intake · Planner · Observer · Summarizer]
    ADK --> Gemini[Google Gemini API]
    Orchestrator --> RiskEngine[Deterministic Risk Engine]
    Orchestrator --> Tools[9 Allowlisted ADK FunctionTools]
    Tools --> FX[Frankfurter Exchange Rate API + Cache]
    Backend --> Audit[SHA-256 Hash-Chained Audit Log]
    Orchestrator --> DB[(Supabase PostgreSQL)]
    Audit --> DB
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for sequence diagrams and deep-dive details.

---

## Database Schema Overview

Migrations live in `backend/src/database/migrations/001_initial_schema.sql`:

| Table | Purpose |
|---|---|
| `users` | Accounts with BCrypt hashes and RBAC role (`requester`, `approver`, `admin`) |
| `vendors` | Vendor directory, status (`active`, `pending_review`, `blocked`), bank last-4 & hash |
| `budgets` | Departmental spending limits and utilization tracking |
| `invoices` | Invoices, line-item JSON, raw text, and payment status |
| `agent_runs` | Persisted workflow state, editable plans, summary, and `halted_by` |
| `payments` | Simulated payment ledger rows (`scheduled`, `settled`, `voided`) |
| `run_steps` | Per-step tool inputs/outputs, risk classification, duration, and errors |
| `approvals` | Persistent HITL approval queue bound to run, step, role, and input hash |
| `audit_log` | Immutable SHA-256 hash-chained log protected by `trg_audit_log_immutable` |
| `policy_settings` | Configurable thresholds, duplicate window, confidence floor, kill switch |
| `vendor_bank_history` | Historical bank hash changes for anomaly detection and rollback |

---

## Agent Architecture

1. **Intake Agent (`intake_agent`)**: Extracts intent, invoice numbers, vendor names, amount, currency, bank-change signals, and ambiguity.
2. **Planner Agent (`planner_agent`)**: Produces a Zod-validated JSON execution plan strictly restricted to the 9 allowlisted tools (`lookup_vendor`, `get_invoice`, `check_budget`, `convert_currency`, `detect_duplicates`, `schedule_payment`, `update_vendor_bank_details`, `send_vendor_notification`, `void_payment`).
3. **Deterministic Risk Classifier (`riskEngine.ts`)**: Computes `LOW`, `MEDIUM`, or `HIGH` risk and binds approvals via canonical SHA-256 input hashing.
4. **Executor (`runOrchestrator.ts`)**: Enforces `MAX_RUN_ITERATIONS = 15`, checks `halted` and `global_kill_switch` before every step, enforces argument provenance, pauses on `awaiting_approval`, and resumes on human decision.
5. **Observer Agent (`observer_agent`)**: Evaluates step outcomes and rejections to decide `continue`, `replan`, `escalate`, `ask_clarification`, or `stop_safely`.
6. **Summarizer Agent (`summarizer_agent`)**: Generates the final execution report.

---

## Risk Policy Table

| Risk Level | Triggers | Approval Gate |
|---|---|---|
| **LOW** (Green) | Read-only tools; simulated payments `<= $1,000` USD for active verified vendors within budget, no duplicates/injection | Automatic execution |
| **MEDIUM** (Amber) | Payments `> $1,000` and `<= $10,000` USD; non-USD currency conversion; budget utilization `>= 90%`; vendor notifications; payment voiding | `approver` or `admin` (cannot be run creator) |
| **HIGH** (Red) | Payments `> $10,000` USD; bank-detail changes; `blocked` or `pending_review` vendors; recent bank change; duplicate invoice; line-item mismatch; budget exceeded; prompt injection; low model confidence; unverified critical args | `admin` only |

---

## Security & Safety Measures

- **Untrusted-content isolation**: Raw invoice text and tool outputs are stripped of zero-width/bidi characters and wrapped in `<untrusted_data>`.
- **Prompt-injection scanner**: Flags instruction overrides, forced approvals, bank redirections, and prompt exfiltration; raises risk to `HIGH` and displays a UI warning banner.
- **Separation of duties**: Requesters can never approve or reject runs they created (`403 Forbidden`).
- **Cryptographic approval binding**: Edited inputs invalidate prior approvals and trigger fresh risk classification.
- **Hash-chained audit log**: `GET /audit/verify` detects any tampering; `GET /audit/export` exports CSV.
- **STOP, Global Kill Switch & Undo**: Immediate run halting, global write lock, and compensating reversals (`void_payment`, draft retraction, bank restoration).

See [docs/SECURITY.md](docs/SECURITY.md) for the complete security architecture.

---

## Local Installation & Running (Windows PowerShell)

### 1. Prerequisites
- Node.js `v20.19+` (tested on `v26.15.0`)
- Supabase PostgreSQL project & Google Gemini API key

### 2. Backend Setup
```powershell
Set-Location backend
Copy-Item .env.example .env
# Edit backend/.env with your Supabase Pooler DATABASE_URL, DIRECT_URL, JWT_SECRET, and GEMINI_API_KEY
npm install
npm run migrate
npm run seed
npm run dev
```
Backend runs on `http://localhost:5000` (health check: `GET http://localhost:5000/health`).

### 3. Frontend Setup
```powershell
Set-Location frontend
Copy-Item .env.example .env
# Ensure VITE_API_URL=http://localhost:5000
npm install
npm run dev
```
Frontend runs on `http://localhost:5173`.

---

## Environment Variables

### `backend/.env.example`
- `PORT=5000`
- `NODE_ENV=development`
- `DATABASE_URL` — Supabase **Transaction Pooler** (`postgresql://postgres.<ref>:<pass>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true`)
- `DIRECT_URL` — Supabase **Session Pooler** (`postgresql://postgres.<ref>:<pass>@aws-0-<region>.pooler.supabase.com:5432/postgres`) or Direct IPv6 connection
- `JWT_SECRET` — Strong random secret (>= 16 chars)
- `GEMINI_API_KEY` — Google Gemini API key (backend only)
- `GEMINI_MODEL` — e.g. `gemini-2.5-flash`
- `FRONTEND_URL` — `http://localhost:5173` (or your Vercel URL in production)

### `frontend/.env.example`
- `VITE_API_URL` — Backend URL (`http://localhost:5000` locally, Render URL in production)

---

## Testing Commands

```powershell
# Backend TypeScript check & full unit/integration/security suite
Set-Location backend
npm run build
npm test

# Frontend TypeScript check, production bundle & UI tests
Set-Location ..\frontend
npm run build
npm test
```

---

## Deployment Guide

### 1. Supabase (Database)
1. Create a Supabase project.
2. Open **Connect** in the Supabase dashboard and copy the **Transaction Pooler** URI (`DATABASE_URL`) and **Session Pooler** URI (`DIRECT_URL`).
3. Run `npm run migrate` and `npm run seed` from `backend/` (or paste `backend/src/database/migrations/001_initial_schema.sql` into the Supabase SQL Editor).

### 2. Render (Backend Web Service)
1. Push the repository to GitHub.
2. In Render, create a **Blueprint** or **Web Service** using [render.yaml](render.yaml) (`rootDir: backend`, `buildCommand: npm install && npm run build`, `startCommand: npm start`, `healthCheckPath: /health`).
3. Add `DATABASE_URL`, `DIRECT_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `JWT_SECRET`, and `FRONTEND_URL` (your Vercel domain) in Render's Environment settings.

### 3. Vercel (Frontend SPA)
1. Import the GitHub repository in Vercel and set **Root Directory** to `frontend`.
2. [frontend/vercel.json](frontend/vercel.json) configures SPA rewrites (`/(.*) -> /index.html`).
3. Add `VITE_API_URL` pointing to your deployed Render service URL and deploy.

---

## Demo Credentials

| Role | Email | Password |
|---|---|---|
| Requester | `requester@financeops.local` | `GuardianDemo!2026` |
| Approver | `approver@financeops.local` | `GuardianDemo!2026` |
| Admin | `admin@financeops.local` | `GuardianDemo!2026` |

See [DEMO.md](DEMO.md) for the step-by-step live demo walkthrough.

---

## Hackathon Submission Copy

- **Short Problem Statement**:  
  Accounts-payable teams face high fraud, duplicate-payment, and prompt-injection risks when automating invoice workflows with LLMs. Autonomous agents without deterministic guardrails cannot safely handle high-value payments, vendor bank-detail changes, or human separation of duties.

- **Short Solution Description**:  
  Finance Ops Guardian is a Human-in-the-Loop Accounts Payable agent built with Google ADK for JavaScript (`@google/adk`), Gemini, Express, React, and Supabase PostgreSQL. AI agents handle natural-language intake, planning, observation, and summarization, while a deterministic backend Risk Engine enforces configurable USD thresholds, prompt-injection detection, RBAC separation of duties, persistent pause/resume approvals, live SSE tracing, STOP/kill-switch/undo controls, and a SHA-256 hash-chained audit trail.
