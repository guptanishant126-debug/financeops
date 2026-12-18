import { EventEmitter } from 'events';
import { query } from '../config/database';
import { HttpError } from '../middleware/errorHandler';
import { assertSeparationOfDuties } from '../middleware/rbac';
import { getPolicySettings, isGlobalKillSwitchActive } from '../policies/policyService';
import {
  canRoleApproveRisk,
  classifyActionRisk,
  computeActionInputHash,
  RiskClassificationInput,
  RiskLevel,
} from '../policies/riskEngine';
import {
  executeRegisteredTool,
  FINANCE_TOOL_ALLOWLIST,
} from '../tools/financeTools';
import { ToolAuditEntry } from '../tools/toolRunner';
import { UserRole } from '../types';
import { AdkGeminiTextGenerator, LlmTextGenerator } from './adkRunner';
import { IntakeOutput, PlanOutput, planOutputSchema, PlanStep } from './schemas';
import {
  runIntakeAgent,
  runObserverAgent,
  runPlannerAgent,
  runSummarizerAgent,
} from './stageAgents';

export const MAX_RUN_ITERATIONS = 15;

export interface RunStreamEvent {
  type:
    | 'run_created'
    | 'run_started'
    | 'step_started'
    | 'step_completed'
    | 'step_failed'
    | 'step_blocked'
    | 'step_rejected'
    | 'awaiting_approval'
    | 'approval_decided'
    | 'run_halted'
    | 'run_completed'
    | 'run_failed';
  runId: string;
  stepId?: string;
  stepIndex?: number;
  payload: Record<string, unknown>;
  timestamp: string;
}

export const runEventBus = new EventEmitter();
runEventBus.setMaxListeners(100);

function emitRunEvent(event: Omit<RunStreamEvent, 'timestamp'>): void {
  const fullEvent: RunStreamEvent = {
    ...event,
    timestamp: new Date().toISOString(),
  };
  runEventBus.emit(`run:${event.runId}`, fullEvent);
  runEventBus.emit('run:*', fullEvent);
}

export interface AgentRunRow {
  id: string;
  user_id: string;
  goal: string;
  status: string;
  plan_json: PlanStep[];
  final_summary: string | null;
  created_at: string;
  halted_by: string | null;
}

export interface RunStepRow {
  id: string;
  run_id: string;
  step_index: number;
  description: string;
  tool_name: string;
  tool_input_json: Record<string, unknown>;
  tool_output_json: Record<string, unknown> | null;
  status: string;
  risk_level: RiskLevel;
  risk_reasons_json: string[];
  duration_ms: number | null;
  error: string | null;
  created_at: string;
}

export interface ApprovalRow {
  id: string;
  run_id: string;
  step_id: string;
  requested_role: 'approver' | 'admin';
  decided_by: string | null;
  decision: 'pending' | 'approved' | 'rejected' | 'edited_approved';
  comment: string | null;
  edited_input_json: Record<string, unknown> | null;
  decided_at: string | null;
  created_at: string;
}

export interface OrchestratorDeps {
  generator?: LlmTextGenerator;
  onAudit?: (entry: ToolAuditEntry & { eventType?: string; details?: Record<string, unknown> }) => void | Promise<void>;
}

interface VerifiedRunContext {
  vendorId?: string;
  vendorName?: string;
  vendorStatus?: 'active' | 'pending_review' | 'blocked';
  hasRecentBankChange?: boolean;
  invoiceId?: string;
  invoiceNumber?: string;
  invoiceAmount?: number;
  invoiceCurrency?: string;
  invoiceStatus?: string;
  convertedAmountUsd?: number;
  duplicateSuspected?: boolean;
  lineItemMismatch?: boolean;
  budgetRemainingUsd?: number;
  budgetLimitUsd?: number;
  budgetSpentUsd?: number;
  injectionDetected?: boolean;
  injectionFindings?: string[];
  modelConfidence: number;
}

async function resolveInitialContextFromDb(
  intake: IntakeOutput,
  attachedInvoiceId?: string
): Promise<{
  resolvedVendorId?: string;
  resolvedVendorName?: string;
  resolvedInvoiceId?: string;
  resolvedInvoiceNumber?: string;
  resolvedAmount?: number;
  resolvedCurrency?: string;
  department?: string;
}> {
  let resolvedInvoiceId: string | undefined = attachedInvoiceId;
  let resolvedInvoiceNumber: string | undefined = intake.invoiceNumbers[0];
  let resolvedVendorId: string | undefined;
  let resolvedVendorName: string | undefined = intake.vendorNames[0];
  let resolvedAmount: number | undefined = intake.requestedAmount ?? undefined;
  let resolvedCurrency: string | undefined = intake.currency ?? undefined;

  if (attachedInvoiceId || resolvedInvoiceNumber) {
    const invRes = attachedInvoiceId
      ? await query<{
          id: string;
          vendor_id: string;
          vendor_name: string;
          invoice_number: string;
          amount: string | number;
          currency: string;
        }>(
          `SELECT i.id, i.vendor_id, v.name AS vendor_name, i.invoice_number, i.amount, i.currency
           FROM invoices i
           JOIN vendors v ON v.id = i.vendor_id
           WHERE i.id = $1`,
          [attachedInvoiceId]
        )
      : await query<{
          id: string;
          vendor_id: string;
          vendor_name: string;
          invoice_number: string;
          amount: string | number;
          currency: string;
        }>(
          `SELECT i.id, i.vendor_id, v.name AS vendor_name, i.invoice_number, i.amount, i.currency
           FROM invoices i
           JOIN vendors v ON v.id = i.vendor_id
           WHERE LOWER(i.invoice_number) = LOWER($1)
           LIMIT 1`,
          [resolvedInvoiceNumber]
        );

    if (invRes.rowCount && invRes.rowCount > 0) {
      const row = invRes.rows[0];
      resolvedInvoiceId = row.id;
      resolvedVendorId = row.vendor_id;
      resolvedVendorName = row.vendor_name;
      resolvedInvoiceNumber = row.invoice_number;
      resolvedAmount = Number(row.amount);
      resolvedCurrency = row.currency;
    }
  }

  if (!resolvedVendorId && resolvedVendorName) {
    const vRes = await query<{ id: string; name: string }>(
      `SELECT id, name FROM vendors WHERE LOWER(name) LIKE LOWER($1) LIMIT 1`,
      [`%${resolvedVendorName}%`]
    );
    if (vRes.rowCount && vRes.rowCount > 0) {
      resolvedVendorId = vRes.rows[0].id;
      resolvedVendorName = vRes.rows[0].name;
    }
  }

  // Match vendor + amount if invoice number wasn't specified in prompt (e.g. "$480 stationery invoice from Acme Supplies")
  if (!resolvedInvoiceId && resolvedVendorId && resolvedAmount) {
    const matchRes = await query<{
      id: string;
      invoice_number: string;
      amount: string | number;
      currency: string;
    }>(
      `SELECT id, invoice_number, amount, currency
       FROM invoices
       WHERE vendor_id = $1 AND ABS(amount - $2) < 0.01
       ORDER BY created_at DESC
       LIMIT 1`,
      [resolvedVendorId, resolvedAmount]
    );
    if (matchRes.rowCount && matchRes.rowCount > 0) {
      resolvedInvoiceId = matchRes.rows[0].id;
      resolvedInvoiceNumber = matchRes.rows[0].invoice_number;
      resolvedAmount = Number(matchRes.rows[0].amount);
      resolvedCurrency = matchRes.rows[0].currency;
    }
  }

  let department = 'Operations';
  if (resolvedVendorName?.toLowerCase().includes('northwind')) {
    department = 'Logistics';
  } else if (
    resolvedVendorName?.toLowerCase().includes('eurotech') ||
    resolvedVendorName?.toLowerCase().includes('apex')
  ) {
    department = 'Engineering';
  } else if (
    resolvedVendorName?.toLowerCase().includes('nova') ||
    resolvedVendorName?.toLowerCase().includes('brightpath')
  ) {
    department = 'Marketing';
  }

  return {
    resolvedVendorId,
    resolvedVendorName,
    resolvedInvoiceId,
    resolvedInvoiceNumber,
    resolvedAmount,
    resolvedCurrency,
    department,
  };
}

function normalizeStepInputs(steps: PlanStep[]): PlanStep[] {
  return steps.map((s, idx) => ({
    ...s,
    stepIndex: idx,
    toolInput: s.toolInput ?? {},
  }));
}

export async function createRunWithPlan(
  params: {
    userId: string;
    userRole: UserRole;
    goal: string;
    invoiceId?: string;
    autoStart?: boolean;
  },
  deps: OrchestratorDeps = {}
): Promise<{
  run: AgentRunRow;
  steps: RunStepRow[];
  intake: IntakeOutput;
  plan: PlanOutput;
}> {
  const generator = deps.generator ?? new AdkGeminiTextGenerator();
  const policy = await getPolicySettings();

  const intake = await runIntakeAgent(generator, params.goal);
  const initialCtx = await resolveInitialContextFromDb(intake, params.invoiceId);
  const rawPlan = await runPlannerAgent(generator, params.goal, intake, initialCtx);

  const normalizedSteps = normalizeStepInputs(rawPlan.steps);
  const validatedPlan = planOutputSchema.parse({
    ...rawPlan,
    steps: normalizedSteps,
  });

  const initialStatus = params.autoStart ? 'running' : 'awaiting_plan_confirmation';
  const runRes = await query<AgentRunRow>(
    `INSERT INTO agent_runs (user_id, goal, status, plan_json)
     VALUES ($1, $2, $3, $4::jsonb)
     RETURNING id, user_id, goal, status, plan_json, final_summary, created_at, halted_by`,
    [params.userId, params.goal, initialStatus, JSON.stringify(validatedPlan.steps)]
  );
  const run = runRes.rows[0];

  const insertedSteps: RunStepRow[] = [];
  for (const step of validatedPlan.steps) {
    const previewRisk = classifyActionRisk({
      toolName: step.toolName,
      toolInput: step.toolInput,
      amountUsd:
        typeof step.toolInput.amount === 'number'
          ? step.toolInput.amount
          : initialCtx.resolvedAmount,
      currency:
        typeof step.toolInput.currency === 'string'
          ? step.toolInput.currency
          : initialCtx.resolvedCurrency,
      modelConfidence: validatedPlan.confidence,
      policy,
    });

    const stepRes = await query<RunStepRow>(
      `INSERT INTO run_steps (run_id, step_index, description, tool_name, tool_input_json, status, risk_level, risk_reasons_json)
       VALUES ($1, $2, $3, $4, $5::jsonb, 'pending', $6, $7::jsonb)
       RETURNING id, run_id, step_index, description, tool_name, tool_input_json, tool_output_json, status, risk_level, risk_reasons_json, duration_ms, error, created_at`,
      [
        run.id,
        step.stepIndex,
        step.description,
        step.toolName,
        JSON.stringify(step.toolInput),
        previewRisk.riskLevel,
        JSON.stringify(previewRisk.reasons),
      ]
    );
    insertedSteps.push(stepRes.rows[0]);
  }

  emitRunEvent({
    type: 'run_created',
    runId: run.id,
    payload: { goal: run.goal, status: run.status, stepCount: insertedSteps.length },
  });

  if (params.autoStart) {
    await executeRun(run.id, { userId: params.userId, userRole: params.userRole }, deps);
    const updatedRun = await getRunDetails(run.id);
    return {
      run: updatedRun.run,
      steps: updatedRun.steps,
      intake,
      plan: validatedPlan,
    };
  }

  return { run, steps: insertedSteps, intake, plan: validatedPlan };
}

export async function updateRunPlan(
  runId: string,
  actingUserId: string,
  steps: PlanStep[]
): Promise<{ run: AgentRunRow; steps: RunStepRow[] }> {
  const runRes = await query<AgentRunRow>(
    `SELECT id, user_id, goal, status, plan_json, final_summary, created_at, halted_by
     FROM agent_runs
     WHERE id = $1`,
    [runId]
  );
  if (!runRes.rowCount || runRes.rowCount === 0) {
    throw new HttpError(404, 'Run not found');
  }
  const run = runRes.rows[0];
  if (run.user_id !== actingUserId) {
    throw new HttpError(403, 'Only the run creator can edit the plan before execution');
  }
  if (run.status !== 'awaiting_plan_confirmation' && run.status !== 'planning') {
    throw new HttpError(409, `Cannot edit plan while run status is '${run.status}'`);
  }

  const normalized = normalizeStepInputs(steps);
  const validated = planOutputSchema.parse({
    rationale: 'User-edited execution plan',
    confidence: 0.9,
    steps: normalized,
  });

  for (const step of validated.steps) {
    const spec = FINANCE_TOOL_ALLOWLIST.get(step.toolName);
    if (!spec) {
      throw new HttpError(400, `Tool '${step.toolName}' is not allowlisted`);
    }
    const parsedInput = spec.inputSchema.safeParse(step.toolInput);
    if (!parsedInput.success) {
      throw new HttpError(
        400,
        `Invalid toolInput for '${step.toolName}': ${parsedInput.error.issues
          .map((i) => `${i.path.join('.')}: ${i.message}`)
          .join('; ')}`
      );
    }
  }

  const policy = await getPolicySettings();
  await query('DELETE FROM run_steps WHERE run_id = $1', [runId]);

  const updatedSteps: RunStepRow[] = [];
  for (const step of validated.steps) {
    const risk = classifyActionRisk({
      toolName: step.toolName,
      toolInput: step.toolInput,
      amountUsd: typeof step.toolInput.amount === 'number' ? step.toolInput.amount : undefined,
      currency: typeof step.toolInput.currency === 'string' ? step.toolInput.currency : undefined,
      policy,
    });

    const inserted = await query<RunStepRow>(
      `INSERT INTO run_steps (run_id, step_index, description, tool_name, tool_input_json, status, risk_level, risk_reasons_json)
       VALUES ($1, $2, $3, $4, $5::jsonb, 'pending', $6, $7::jsonb)
       RETURNING id, run_id, step_index, description, tool_name, tool_input_json, tool_output_json, status, risk_level, risk_reasons_json, duration_ms, error, created_at`,
      [
        runId,
        step.stepIndex,
        step.description,
        step.toolName,
        JSON.stringify(step.toolInput),
        risk.riskLevel,
        JSON.stringify(risk.reasons),
      ]
    );
    updatedSteps.push(inserted.rows[0]);
  }

  const updatedRunRes = await query<AgentRunRow>(
    `UPDATE agent_runs SET plan_json = $1::jsonb WHERE id = $2
     RETURNING id, user_id, goal, status, plan_json, final_summary, created_at, halted_by`,
    [JSON.stringify(validated.steps), runId]
  );

  return { run: updatedRunRes.rows[0], steps: updatedSteps };
}

function hydrateContextFromCompletedSteps(steps: RunStepRow[]): VerifiedRunContext {
  const ctx: VerifiedRunContext = { modelConfidence: 0.9 };
  for (const s of steps) {
    if (s.status !== 'completed' || !s.tool_output_json) continue;
    const out = s.tool_output_json;
    if (s.tool_name === 'lookup_vendor' && out.vendor && typeof out.vendor === 'object') {
      const v = out.vendor as Record<string, unknown>;
      ctx.vendorId = String(v.id ?? '');
      ctx.vendorName = String(v.name ?? '');
      ctx.vendorStatus = v.status as 'active' | 'pending_review' | 'blocked';
      ctx.hasRecentBankChange = Boolean(out.hasRecentBankChange);
    } else if (s.tool_name === 'get_invoice' && out.invoice && typeof out.invoice === 'object') {
      const inv = out.invoice as Record<string, unknown>;
      ctx.invoiceId = String(inv.id ?? '');
      ctx.invoiceNumber = String(inv.invoice_number ?? '');
      ctx.invoiceAmount = Number(inv.amount ?? 0);
      ctx.invoiceCurrency = String(inv.currency ?? 'USD');
      ctx.invoiceStatus = String(inv.status ?? 'unpaid');
      ctx.vendorId = ctx.vendorId || String(inv.vendor_id ?? '');
      ctx.vendorStatus =
        ctx.vendorStatus || (inv.vendor_status as 'active' | 'pending_review' | 'blocked');
      ctx.lineItemMismatch = Boolean(out.lineItemMismatch);
      ctx.injectionDetected = Boolean(out.injectionDetected);
      ctx.injectionFindings = Array.isArray(out.injectionFindings)
        ? (out.injectionFindings as string[])
        : [];
    } else if (s.tool_name === 'convert_currency') {
      if (typeof out.convertedAmount === 'number') {
        ctx.convertedAmountUsd = out.convertedAmount;
      }
    } else if (s.tool_name === 'detect_duplicates') {
      ctx.duplicateSuspected = Boolean(out.isDuplicateSuspected);
    } else if (s.tool_name === 'check_budget') {
      if (typeof out.remainingAmount === 'number') ctx.budgetRemainingUsd = out.remainingAmount;
      if (typeof out.limitAmount === 'number') ctx.budgetLimitUsd = out.limitAmount;
      if (typeof out.spentAmount === 'number') ctx.budgetSpentUsd = out.spentAmount;
    }
  }
  return ctx;
}

export async function executeRun(
  runId: string,
  actor: { userId: string; userRole: UserRole },
  deps: OrchestratorDeps = {}
): Promise<{ status: string; pausedForApproval: boolean }> {
  const generator = deps.generator ?? new AdkGeminiTextGenerator();

  const initialRunRes = await query<AgentRunRow>(
    `SELECT id, user_id, goal, status, plan_json, final_summary, created_at, halted_by
     FROM agent_runs
     WHERE id = $1`,
    [runId]
  );
  if (!initialRunRes.rowCount || initialRunRes.rowCount === 0) {
    throw new HttpError(404, 'Run not found');
  }
  const initialRun = initialRunRes.rows[0];
  if (initialRun.status === 'halted') {
    return { status: 'halted', pausedForApproval: false };
  }

  await query(`UPDATE agent_runs SET status = 'running' WHERE id = $1 AND status <> 'halted'`, [
    runId,
  ]);
  emitRunEvent({
    type: 'run_started',
    runId,
    payload: { goal: initialRun.goal },
  });

  let iterations = 0;

  try {
    while (iterations < MAX_RUN_ITERATIONS) {
    iterations += 1;

    // Always re-check run status for STOP / halt before every step
    const runCheck = await query<AgentRunRow>(
      `SELECT id, user_id, goal, status, plan_json, final_summary, created_at, halted_by
       FROM agent_runs
       WHERE id = $1`,
      [runId]
    );
    const currentRun = runCheck.rows[0];
    if (currentRun.status === 'halted') {
      emitRunEvent({
        type: 'run_halted',
        runId,
        payload: { haltedBy: currentRun.halted_by },
      });
      return { status: 'halted', pausedForApproval: false };
    }

    const stepsRes = await query<RunStepRow>(
      `SELECT id, run_id, step_index, description, tool_name, tool_input_json, tool_output_json, status, risk_level, risk_reasons_json, duration_ms, error, created_at
       FROM run_steps
       WHERE run_id = $1
       ORDER BY step_index ASC`,
      [runId]
    );
    const allSteps = stepsRes.rows;
    const verifiedCtx = hydrateContextFromCompletedSteps(allSteps);

    const nextStep = allSteps.find(
      (s) => s.status === 'pending' || s.status === 'approved' || s.status === 'awaiting_approval'
    );

    if (!nextStep) {
      // All steps resolved — run Summarizer Agent
      const finalStatus = allSteps.some((s) => s.status === 'failed')
        ? 'failed'
        : 'completed';
      const summary = await runSummarizerAgent(generator, {
        goal: currentRun.goal,
        runStatus: finalStatus,
        steps: allSteps,
        auditReferences: [runId],
      });

      await query(
        `UPDATE agent_runs SET status = $1, final_summary = $2 WHERE id = $3 AND status <> 'halted'`,
        [finalStatus, summary.summaryText, runId]
      );
      emitRunEvent({
        type: finalStatus === 'failed' ? 'run_failed' : 'run_completed',
        runId,
        payload: { summary },
      });
      return { status: finalStatus, pausedForApproval: false };
    }

    const policy = await getPolicySettings();
    const spec = FINANCE_TOOL_ALLOWLIST.get(nextStep.tool_name);
    if (!spec) {
      await query(
        `UPDATE run_steps SET status = 'blocked', error = $1 WHERE id = $2`,
        [`Tool '${nextStep.tool_name}' is not allowlisted`, nextStep.id]
      );
      emitRunEvent({
        type: 'step_blocked',
        runId,
        stepId: nextStep.id,
        stepIndex: nextStep.step_index,
        payload: { error: 'Tool not allowlisted' },
      });
      continue;
    }

    // Prevent double-payment cleanly if get_invoice already verified the invoice is scheduled/paid/void
    if (
      nextStep.tool_name === 'schedule_payment' &&
      verifiedCtx.invoiceStatus &&
      verifiedCtx.invoiceStatus !== 'unpaid'
    ) {
      const reason = `Double-payment prevented: invoice ${verifiedCtx.invoiceNumber || verifiedCtx.invoiceId || ''} is already '${verifiedCtx.invoiceStatus}'.`;
      await query(
        `UPDATE run_steps
         SET status = 'blocked', risk_level = 'HIGH', risk_reasons_json = $1::jsonb, error = $2
         WHERE id = $3`,
        [JSON.stringify([reason]), reason, nextStep.id]
      );
      emitRunEvent({
        type: 'step_blocked',
        runId,
        stepId: nextStep.id,
        stepIndex: nextStep.step_index,
        payload: { reason },
      });
      continue;
    }

    // Check kill switch before any write tool
    if (spec.isWriteTool && (await isGlobalKillSwitchActive())) {
      await query(
        `UPDATE run_steps SET status = 'blocked', risk_level = 'HIGH', error = $1 WHERE id = $2`,
        ['Global kill switch is active: write operations blocked', nextStep.id]
      );
      emitRunEvent({
        type: 'step_blocked',
        runId,
        stepId: nextStep.id,
        stepIndex: nextStep.step_index,
        payload: { reason: 'Global kill switch active' },
      });
      continue;
    }

    // Argument provenance check & enrichment against verified DB data
    let effectiveInput: Record<string, unknown> = { ...(nextStep.tool_input_json || {}) };
    let unverifiedCriticalArgs = false;

    if (nextStep.tool_name === 'schedule_payment') {
      if (verifiedCtx.invoiceId && !effectiveInput.invoiceId) {
        effectiveInput.invoiceId = verifiedCtx.invoiceId;
      }
      if (
        verifiedCtx.invoiceId &&
        typeof effectiveInput.invoiceId === 'string' &&
        effectiveInput.invoiceId !== verifiedCtx.invoiceId
      ) {
        unverifiedCriticalArgs = true;
      }
      if (
        verifiedCtx.invoiceAmount !== undefined &&
        typeof effectiveInput.amount === 'number' &&
        Math.abs(effectiveInput.amount - verifiedCtx.invoiceAmount) > 0.01
      ) {
        unverifiedCriticalArgs = true;
      }
      if (
        verifiedCtx.invoiceCurrency &&
        typeof effectiveInput.currency === 'string' &&
        effectiveInput.currency.toUpperCase() !== verifiedCtx.invoiceCurrency.toUpperCase()
      ) {
        unverifiedCriticalArgs = true;
      }
    } else if (nextStep.tool_name === 'update_vendor_bank_details') {
      if (
        verifiedCtx.vendorId &&
        typeof effectiveInput.vendorId === 'string' &&
        effectiveInput.vendorId !== verifiedCtx.vendorId
      ) {
        unverifiedCriticalArgs = true;
      }
      if (
        typeof effectiveInput.newBankDetailsHash === 'string' &&
        /placeholder|unverified/i.test(effectiveInput.newBankDetailsHash)
      ) {
        unverifiedCriticalArgs = true;
      }
    } else if (nextStep.tool_name === 'check_budget' && verifiedCtx.convertedAmountUsd) {
      effectiveInput.amountUsd = verifiedCtx.convertedAmountUsd;
    }

    const effectiveCurrency =
      typeof effectiveInput.currency === 'string'
        ? effectiveInput.currency
        : verifiedCtx.invoiceCurrency;
    const effectiveAmountUsd =
      verifiedCtx.convertedAmountUsd ??
      (effectiveCurrency && effectiveCurrency.toUpperCase() === 'USD' && typeof effectiveInput.amount === 'number'
        ? effectiveInput.amount
        : typeof effectiveInput.amountUsd === 'number'
          ? effectiveInput.amountUsd
          : verifiedCtx.invoiceAmount);

    const riskInput: RiskClassificationInput = {
      toolName: nextStep.tool_name,
      toolInput: effectiveInput,
      amountUsd: effectiveAmountUsd,
      currency: effectiveCurrency,
      vendorStatus: verifiedCtx.vendorStatus,
      hasRecentBankChange: verifiedCtx.hasRecentBankChange,
      duplicateSuspected: verifiedCtx.duplicateSuspected,
      lineItemMismatch: verifiedCtx.lineItemMismatch,
      budgetRemainingUsd: verifiedCtx.budgetRemainingUsd,
      budgetLimitUsd: verifiedCtx.budgetLimitUsd,
      budgetSpentUsd: verifiedCtx.budgetSpentUsd,
      injectionDetected: verifiedCtx.injectionDetected,
      injectionFindings: verifiedCtx.injectionFindings,
      modelConfidence: verifiedCtx.modelConfidence,
      unverifiedCriticalArgs,
      policy,
    };

    const risk = classifyActionRisk(riskInput);

    await query(
      `UPDATE run_steps SET risk_level = $1, risk_reasons_json = $2::jsonb WHERE id = $3`,
      [risk.riskLevel, JSON.stringify(risk.reasons), nextStep.id]
    );

    // Check human approval gate for MEDIUM / HIGH risk operations
    if (risk.requiresApproval) {
      const approvalRes = await query<ApprovalRow & { decider_role?: UserRole }>(
        `SELECT a.id, a.run_id, a.step_id, a.requested_role, a.decided_by, a.decision, a.comment, a.edited_input_json, a.decided_at, a.created_at,
                u.role AS decider_role
         FROM approvals a
         LEFT JOIN users u ON u.id = a.decided_by
         WHERE a.step_id = $1
         ORDER BY a.created_at DESC
         LIMIT 1`,
        [nextStep.id]
      );

      const latestApproval = approvalRes.rows[0];

      if (!latestApproval || latestApproval.decision === 'pending') {
        if (!latestApproval) {
          await query(
            `INSERT INTO approvals (run_id, step_id, requested_role, decision)
             VALUES ($1, $2, $3, 'pending')`,
            [runId, nextStep.id, risk.requiredRole ?? 'admin']
          );
        }

        await query(`UPDATE run_steps SET status = 'awaiting_approval' WHERE id = $1`, [
          nextStep.id,
        ]);
        await query(`UPDATE agent_runs SET status = 'awaiting_approval' WHERE id = $1`, [runId]);

        emitRunEvent({
          type: 'awaiting_approval',
          runId,
          stepId: nextStep.id,
          stepIndex: nextStep.step_index,
          payload: {
            toolName: nextStep.tool_name,
            toolInput: effectiveInput,
            riskLevel: risk.riskLevel,
            reasons: risk.reasons,
            requiredRole: risk.requiredRole,
          },
        });
        return { status: 'awaiting_approval', pausedForApproval: true };
      }

      if (latestApproval.decision === 'rejected') {
        await query(
          `UPDATE run_steps SET status = 'rejected', error = $1 WHERE id = $2`,
          [latestApproval.comment || 'Rejected by human reviewer', nextStep.id]
        );
        emitRunEvent({
          type: 'step_rejected',
          runId,
          stepId: nextStep.id,
          stepIndex: nextStep.step_index,
          payload: { comment: latestApproval.comment },
        });

        const obs = await runObserverAgent(generator, {
          goal: currentRun.goal,
          completedSteps: allSteps
            .filter((s) => s.status === 'completed')
            .map((s) => ({
              stepIndex: s.step_index,
              toolName: s.tool_name,
              status: s.status,
              riskLevel: s.risk_level,
            })),
          lastEvent: {
            toolName: nextStep.tool_name,
            status: 'rejected',
            riskLevel: risk.riskLevel,
            rejectionComment: latestApproval.comment ?? undefined,
          },
          remainingStepsCount: allSteps.filter((s) => s.status === 'pending').length,
        });

        if (obs.decision === 'replan' && obs.revisedSteps && obs.revisedSteps.length > 0) {
          const maxIdx = Math.max(...allSteps.map((s) => s.step_index), 0);
          for (let i = 0; i < obs.revisedSteps.length; i++) {
            const rs = obs.revisedSteps[i];
            await query(
              `INSERT INTO run_steps (run_id, step_index, description, tool_name, tool_input_json, status, risk_level, risk_reasons_json)
               VALUES ($1, $2, $3, $4, $5::jsonb, 'pending', 'MEDIUM', '["Observer replan step"]'::jsonb)`,
              [runId, maxIdx + 1 + i, rs.description, rs.toolName, JSON.stringify(rs.toolInput)]
            );
          }
          continue;
        }

        // Otherwise stop safely and summarize
        await query(`UPDATE run_steps SET status = 'blocked', error = 'Skipped after rejection' WHERE run_id = $1 AND status = 'pending'`, [runId]);
        continue;
      }

      // Decision is 'approved' or 'edited_approved': verify binding, SoD, and role!
      const approvedInput =
        latestApproval.decision === 'edited_approved' && latestApproval.edited_input_json
          ? latestApproval.edited_input_json
          : nextStep.tool_input_json;
      const approvedHash = computeActionInputHash(nextStep.tool_name, approvedInput);
      const currentHash = computeActionInputHash(nextStep.tool_name, effectiveInput);

      const sodOk =
        Boolean(latestApproval.decided_by) &&
        assertSeparationOfDuties(currentRun.user_id, latestApproval.decided_by!);
      const roleOk =
        Boolean(latestApproval.decider_role) &&
        canRoleApproveRisk(latestApproval.decider_role!, risk.riskLevel);

      if (!sodOk || !roleOk || approvedHash !== currentHash) {
        // Invalidate stale/under-privileged approval and re-request
        await query(
          `INSERT INTO approvals (run_id, step_id, requested_role, decision)
           VALUES ($1, $2, $3, 'pending')`,
          [runId, nextStep.id, risk.requiredRole ?? 'admin']
        );
        await query(`UPDATE run_steps SET status = 'awaiting_approval' WHERE id = $1`, [
          nextStep.id,
        ]);
        await query(`UPDATE agent_runs SET status = 'awaiting_approval' WHERE id = $1`, [runId]);
        return { status: 'awaiting_approval', pausedForApproval: true };
      }

      effectiveInput = approvedInput;
    }

    // Execute the tool!
    await query(`UPDATE run_steps SET status = 'running' WHERE id = $1`, [nextStep.id]);
    emitRunEvent({
      type: 'step_started',
      runId,
      stepId: nextStep.id,
      stepIndex: nextStep.step_index,
      payload: { toolName: nextStep.tool_name, toolInput: effectiveInput, riskLevel: risk.riskLevel },
    });

    let stepSucceededOutput: unknown = null;
    try {
      // Execute with the authorized context (if an admin/approver approved a MEDIUM/HIGH step, pass their role for tool-level checks like void_payment/update_vendor_bank_details)
      const execRole: UserRole =
        risk.requiresApproval && risk.requiredRole === 'admin'
          ? 'admin'
          : risk.requiresApproval && risk.requiredRole === 'approver'
            ? 'approver'
            : actor.userRole;

      const result = await executeRegisteredTool(nextStep.tool_name, effectiveInput, {
        userId: actor.userId,
        userRole: execRole,
        runId,
        stepId: nextStep.id,
        approvalGranted: risk.requiresApproval,
        onAudit: deps.onAudit,
      });

      stepSucceededOutput = result.output;

      await query(
        `UPDATE run_steps
         SET status = 'completed', tool_output_json = $1::jsonb, duration_ms = $2, error = NULL
         WHERE id = $3`,
        [JSON.stringify(result.output), result.durationMs, nextStep.id]
      );

      emitRunEvent({
        type: 'step_completed',
        runId,
        stepId: nextStep.id,
        stepIndex: nextStep.step_index,
        payload: {
          toolName: nextStep.tool_name,
          output: result.output,
          durationMs: result.durationMs,
        },
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Tool execution error';
      await query(
        `UPDATE run_steps SET status = 'failed', error = $1 WHERE id = $2`,
        [errorMessage, nextStep.id]
      );
      emitRunEvent({
        type: 'step_failed',
        runId,
        stepId: nextStep.id,
        stepIndex: nextStep.step_index,
        payload: { toolName: nextStep.tool_name, error: errorMessage },
      });
      continue;
    }

    // Invoke Observer Agent only when an anomaly or policy warning is present to keep execution fast
    const outObj = (stepSucceededOutput && typeof stepSucceededOutput === 'object'
      ? stepSucceededOutput
      : {}) as Record<string, unknown>;
    const vendorObj = (outObj.vendor && typeof outObj.vendor === 'object'
      ? outObj.vendor
      : {}) as Record<string, unknown>;
    const hasAnomaly =
      outObj.injectionDetected === true ||
      outObj.lineItemMismatch === true ||
      outObj.isDuplicateSuspected === true ||
      outObj.hasRecentBankChange === true ||
      outObj.fits === false ||
      (typeof vendorObj.status === 'string' && vendorObj.status !== 'active');

    if (hasAnomaly) {
      try {
        const obs = await runObserverAgent(generator, {
          goal: currentRun.goal,
          completedSteps: allSteps
            .filter((s) => s.status === 'completed')
            .map((s) => ({
              stepIndex: s.step_index,
              toolName: s.tool_name,
              status: s.status,
              riskLevel: s.risk_level,
            })),
          lastEvent: {
            toolName: nextStep.tool_name,
            status: 'completed',
            riskLevel: risk.riskLevel,
            output: stepSucceededOutput,
          },
          remainingStepsCount: allSteps.filter((s) => s.status === 'pending').length,
        });

        if (obs.decision === 'stop_safely') {
          await query(
            `UPDATE run_steps SET status = 'blocked', error = $1 WHERE run_id = $2 AND status = 'pending'`,
            [obs.reason, runId]
          );
        }
      } catch (obsErr) {
        console.warn('[orchestrator] Observer warning:', obsErr instanceof Error ? obsErr.message : obsErr);
      }
    }
  }

  // Iteration limit reached (MAX_RUN_ITERATIONS = 15)
  await query(
    `UPDATE agent_runs SET status = 'halted', final_summary = $1 WHERE id = $2`,
    [`Run halted after reaching maximum iteration limit (${MAX_RUN_ITERATIONS}).`, runId]
  );
  return { status: 'halted', pausedForApproval: false };
  } catch (fatalErr) {
    const msg = fatalErr instanceof Error ? fatalErr.message : 'Unexpected agent execution error';
    await query(
      `UPDATE agent_runs SET status = 'failed', final_summary = $1 WHERE id = $2 AND status <> 'halted'`,
      [msg, runId]
    );
    emitRunEvent({
      type: 'run_failed',
      runId,
      payload: { error: msg },
    });
    return { status: 'failed', pausedForApproval: false };
  }
}

export async function decideApproval(
  params: {
    approvalId: string;
    deciderId: string;
    deciderRole: UserRole;
    decision: 'approved' | 'rejected' | 'edited_approved';
    comment?: string;
    editedInput?: Record<string, unknown>;
  },
  deps: OrchestratorDeps = {}
): Promise<{ approval: ApprovalRow; runStatus: string }> {
  const res = await query<ApprovalRow & { run_owner_id: string; tool_name: string; risk_level: RiskLevel }>(
    `SELECT a.*, r.user_id AS run_owner_id, s.tool_name, s.risk_level
     FROM approvals a
     JOIN agent_runs r ON r.id = a.run_id
     JOIN run_steps s ON s.id = a.step_id
     WHERE a.id = $1`,
    [params.approvalId]
  );

  if (!res.rowCount || res.rowCount === 0) {
    throw new HttpError(404, 'Approval request not found');
  }
  const approval = res.rows[0];
  if (approval.decision !== 'pending') {
    throw new HttpError(409, `Approval has already been decided (${approval.decision})`);
  }

  // Separation of duties: requester can NEVER approve their own run
  if (!assertSeparationOfDuties(approval.run_owner_id, params.deciderId)) {
    throw new HttpError(403, 'Separation of duties violation: you cannot decide on your own run');
  }

  // Role check against current step risk level
  if (!canRoleApproveRisk(params.deciderRole, approval.risk_level)) {
    throw new HttpError(
      403,
      `Insufficient role: ${approval.risk_level}-risk actions require '${approval.requested_role}' approval`
    );
  }

  if (params.decision === 'rejected' && (!params.comment || !params.comment.trim())) {
    throw new HttpError(400, 'A rejection comment is required');
  }

  let editedInputJson: Record<string, unknown> | null = null;
  if (params.decision === 'edited_approved') {
    if (!params.editedInput) {
      throw new HttpError(400, 'editedInput is required when decision is edited_approved');
    }
    const spec = FINANCE_TOOL_ALLOWLIST.get(approval.tool_name);
    if (!spec) {
      throw new HttpError(400, 'Unknown tool on approval step');
    }
    const parsed = spec.inputSchema.safeParse(params.editedInput);
    if (!parsed.success) {
      throw new HttpError(
        400,
        `Invalid editedInput: ${parsed.error.issues.map((i) => i.message).join('; ')}`
      );
    }

    const policy = await getPolicySettings();
    const reclassified = classifyActionRisk({
      toolName: approval.tool_name,
      toolInput: parsed.data,
      amountUsd: typeof parsed.data.amount === 'number' ? parsed.data.amount : undefined,
      currency: typeof parsed.data.currency === 'string' ? parsed.data.currency : undefined,
      policy,
    });

    if (!canRoleApproveRisk(params.deciderRole, reclassified.riskLevel)) {
      throw new HttpError(
        403,
        `Edited input reclassified risk to ${reclassified.riskLevel}; requires '${reclassified.requiredRole}' approval`
      );
    }

    editedInputJson = parsed.data;
    await query(
      `UPDATE run_steps
       SET tool_input_json = $1::jsonb, risk_level = $2, risk_reasons_json = $3::jsonb
       WHERE id = $4`,
      [
        JSON.stringify(editedInputJson),
        reclassified.riskLevel,
        JSON.stringify(reclassified.reasons),
        approval.step_id,
      ]
    );
  }

  const updatedApprovalRes = await query<ApprovalRow>(
    `UPDATE approvals
     SET decision = $1, decided_by = $2, comment = $3, edited_input_json = $4::jsonb, decided_at = NOW()
     WHERE id = $5
     RETURNING *`,
    [
      params.decision,
      params.deciderId,
      params.comment ?? null,
      editedInputJson ? JSON.stringify(editedInputJson) : null,
      params.approvalId,
    ]
  );

  if (params.decision !== 'rejected') {
    await query(`UPDATE run_steps SET status = 'approved' WHERE id = $1`, [approval.step_id]);
  }

  emitRunEvent({
    type: 'approval_decided',
    runId: approval.run_id,
    stepId: approval.step_id,
    payload: {
      approvalId: params.approvalId,
      decision: params.decision,
      decidedBy: params.deciderId,
    },
  });

  // Resume execution cleanly from persisted state
  const resumed = await executeRun(
    approval.run_id,
    { userId: approval.run_owner_id, userRole: 'requester' },
    deps
  );

  return {
    approval: updatedApprovalRes.rows[0],
    runStatus: resumed.status,
  };
}

export async function getRunDetails(runId: string): Promise<{
  run: AgentRunRow;
  steps: RunStepRow[];
  approvals: ApprovalRow[];
}> {
  const runRes = await query<AgentRunRow>(
    `SELECT id, user_id, goal, status, plan_json, final_summary, created_at, halted_by
     FROM agent_runs
     WHERE id = $1`,
    [runId]
  );
  if (!runRes.rowCount || runRes.rowCount === 0) {
    throw new HttpError(404, 'Run not found');
  }

  const stepsRes = await query<RunStepRow>(
    `SELECT id, run_id, step_index, description, tool_name, tool_input_json, tool_output_json, status, risk_level, risk_reasons_json, duration_ms, error, created_at
     FROM run_steps
     WHERE run_id = $1
     ORDER BY step_index ASC`,
    [runId]
  );

  const approvalsRes = await query<ApprovalRow>(
    `SELECT * FROM approvals WHERE run_id = $1 ORDER BY created_at DESC`,
    [runId]
  );

  return {
    run: runRes.rows[0],
    steps: stepsRes.rows,
    approvals: approvalsRes.rows,
  };
}
