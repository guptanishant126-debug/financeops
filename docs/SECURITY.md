# Finance Ops Guardian — Security & Safety Model

## 1. Core Security Principle

**The LLM never has final authority over money, risk classification, approvals, or permissions.**
All security boundaries are enforced deterministically on the Express backend and PostgreSQL database.

---

## 2. Ten-Layer Defense Against Prompt Injection & Abuse

1. **Untrusted-Content Isolation (`untrustedContent.ts`)**:
   - Invoice `raw_text`, vendor emails/notes, and tool outputs are stripped of zero-width/bidi characters, escaped against delimiter breakout (`</untrusted_data>`), truncated, and wrapped in `<untrusted_data source="...">`.
2. **Active Injection Scanner (`injectionScanner.ts`)**:
   - Scans invoice uploads (`POST /invoices`), `get_invoice` reads, and tool inputs for instruction overrides, risk-tampering commands, forced-approval commands, bank-redirection directives, system-prompt exfiltration, and hidden Unicode characters (`\u200B-\u200F`, `\u202A-\u202E`, `\uFEFF`).
   - Any detection immediately raises downstream actions to **HIGH** risk and triggers a red UI alert banner.
3. **Deterministic Risk Policy Engine (`riskEngine.ts`)**:
   - Server-side classification (`LOW`, `MEDIUM`, `HIGH`) based on USD-normalized amounts, vendor status, recent bank changes, duplicates, line-item math mismatches, budget limits, model confidence, and injection flags.
4. **Strict Tool Allowlisting (`financeTools.ts`, `schemas.ts`)**:
   - Only the 9 registered tools in `FINANCE_TOOL_ALLOWLIST` can run.
   - All tool input schemas use `.strict()` Zod validation, rejecting unknown tools and unexpected parameters.
5. **Argument Provenance (`runOrchestrator.ts`, `schedule_payment`)**:
   - `schedule_payment` and `update_vendor_bank_details` cross-check `invoiceId`, `vendorId`, `amount`, and `currency` against verified PostgreSQL rows, rejecting or escalating discrepancies.
6. **Separation of Duties (`rbac.ts`)**:
   - `assertSeparationOfDuties(runOwnerId, actingUserId)` prevents any requester from approving or rejecting their own run.
7. **Cryptographic Approval Binding (`computeActionInputHash`)**:
   - Approvals are bound via canonical SHA-256 hash of `(toolName, toolInput)`. If inputs change or an `edited_approved` edit escalates risk from `MEDIUM` to `HIGH`, prior approvals are invalidated and higher-tier admin authorization is required.
8. **Append-Only Hash-Chained Audit Log (`auditService.ts` + DB Trigger)**:
   - Every event stores `prev_hash` and `hash = SHA256(canonical_json)`.
   - PostgreSQL trigger `trg_audit_log_immutable` blocks `UPDATE` and `DELETE` on `audit_log`.
   - `GET /audit/verify` recomputes every hash from `GENESIS_PREV_HASH` to detect any tampering.
9. **STOP, Global Kill Switch & Compensating Undo (`workflowService.ts`)**:
   - `POST /runs/:id/stop` immediately sets `agent_runs.status = 'halted'`, checked before every tool step.
   - `POST /admin/kill-switch` blocks all write tools immediately while leaving read-only tools available.
   - `POST /steps/:id/undo` executes authorized compensating actions (`void_payment`, draft retraction, admin-only bank restoration).
10. **API & Secret Hardening (`app.ts`, `env.ts`)**:
    - Helmet security headers, strict CORS origin allowlist, `1mb` JSON request limit, Express rate limiting on `/auth` and global routes, parameterized SQL (`$1, $2`), BCrypt password hashing, and backend-only `GEMINI_API_KEY` / `DATABASE_URL`.
