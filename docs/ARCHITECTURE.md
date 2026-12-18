# Finance Ops Guardian — System Architecture

## 1. High-Level Overview

Finance Ops Guardian separates **AI reasoning** (Google ADK for JavaScript + Gemini) from **deterministic authority** (PostgreSQL-backed policy engine, RBAC, and human approval gates).

```mermaid
flowchart LR
    U[Accounts Payable User<br/>Requester / Approver / Admin] -->|HTTPS / JWT / SSE| FE[React + Vite Frontend<br/>Vercel]
    FE -->|REST + EventSource| API[Express + TypeScript API<br/>Render]
    API --> AUTH[JWT + RBAC + SoD Middleware]
    API --> ORCH[Persistent Run Orchestrator]
    ORCH --> ADK[Google ADK LlmAgent + Runner<br/>Intake / Planner / Observer / Summarizer]
    ADK -->|GEMINI_API_KEY| GEM[Google Gemini API]
    ORCH --> RISK[Deterministic Risk Engine]
    ORCH --> TOOLS[Allowlisted ADK FunctionTools<br/>9 Read/Write Tools]
    TOOLS -->|Live FX + Fallback| FX[Frankfurter API]
    API --> AUDIT[SHA-256 Hash-Chained Audit Log]
    ORCH -->|State + Ledger| DB[(Supabase PostgreSQL)]
    AUDIT --> DB
```

---

## 2. Google ADK Agent Pipeline

Implemented in `backend/src/agents/`:
- **ADK Runner (`adkRunner.ts`)**: Uses official `@google/adk` (`LlmAgent`, `Runner`, `InMemorySessionService`, `Gemini`, `stringifyContent`). Wraps calls with 3x exponential backoff for transient errors and 1x schema-feedback retry for invalid JSON.
- **Intake Agent (`intake_agent`)**: Extracts intent, invoice numbers, vendor names, monetary amounts, currency, bank-change requests, and ambiguity.
- **Planner Agent (`planner_agent`)**: Generates a Zod-validated JSON execution plan strictly constrained to `FINANCE_TOOL_ALLOWLIST`.
- **Risk Classifier (`riskEngine.ts`)**: Evaluates every planned step deterministically using database provenance and `policy_settings`.
- **Executor (`runOrchestrator.ts`)**: Loops up to `MAX_RUN_ITERATIONS = 15`. Before every step, re-reads `agent_runs.status` (STOP check), checks `global_kill_switch`, enforces argument provenance, enforces approval binding (`computeActionInputHash`), and executes via `executeRegisteredTool`.
- **Observer Agent (`observer_agent`)**: Evaluates tool results and rejections to decide `continue`, `replan`, `escalate`, `ask_clarification`, or `stop_safely`.
- **Summarizer Agent (`summarizer_agent`)**: Produces a structured report stored in `agent_runs.final_summary`.

---

## 3. Persistent Pause / Resume & SSE Flow

```mermaid
sequenceDiagram
    participant R as Requester
    participant API as Express Backend
    participant DB as Supabase PostgreSQL
    participant ADK as Google ADK Agents
    participant A as Approver / Admin

    R->>API: POST /runs (goal)
    API->>ADK: Intake + Planner
    API->>DB: Insert agent_runs + run_steps
    API->>DB: Run read-only tools (lookup_vendor, get_invoice, etc.)
    API->>API: classifyActionRisk() -> MEDIUM / HIGH
    API->>DB: Insert approvals (pending) & set status = awaiting_approval
    API-->>R: SSE event: awaiting_approval
    A->>API: POST /approvals/:id/decide (approved / rejected / edited_approved)
    API->>API: Verify SoD + Role + Input Hash
    API->>DB: Update approvals + resume executeRun()
    API-->>R: SSE event: step_completed / run_completed
```

---

## 4. Database Schema (11 Tables)

Defined in `backend/src/database/migrations/001_initial_schema.sql`:
1. `users` — Accounts and BCrypt password hashes (`requester`, `approver`, `admin`).
2. `vendors` — Vendor profiles, status (`active`, `pending_review`, `blocked`), bank last4 & SHA-256 hash.
3. `budgets` — Department & category budgets (`limit_amount`, `spent_amount`).
4. `invoices` — Uploaded/seeded invoices, line items JSONB, raw text, and payment status.
5. `agent_runs` — Persistent workflow state (`planning`, `awaiting_plan_confirmation`, `running`, `awaiting_approval`, `completed`, `halted`, `failed`).
6. `payments` — Simulated ledger payment records (`scheduled`, `settled`, `voided`). Never moves real funds.
7. `run_steps` — Step-by-step execution trace, tool inputs/outputs, risk level, risk reasons, duration, errors.
8. `approvals` — Human decisions bound to `run_id`, `step_id`, `requested_role`, `decided_by`, and `edited_input_json`.
9. `audit_log` — Append-only SHA-256 hash-chained ledger protected by PostgreSQL trigger `trg_audit_log_immutable`.
10. `policy_settings` — Configurable risk thresholds, duplicate window, confidence threshold, and `global_kill_switch`.
11. `vendor_bank_history` — Historical log of vendor bank hash changes for anomaly detection and rollback.
