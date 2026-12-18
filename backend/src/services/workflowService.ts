import {
  AgentRunRow,
  getRunDetails,
  RunStepRow,
  runEventBus,
} from '../agents/runOrchestrator';
import { query } from '../config/database';
import { HttpError } from '../middleware/errorHandler';
import { getPolicySettings, isGlobalKillSwitchActive } from '../policies/policyService';
import { classifyActionRisk } from '../policies/riskEngine';
import { appendAuditEvent } from '../security/auditService';
import { scanForPromptInjection } from '../security/injectionScanner';
import { executeRegisteredTool } from '../tools/financeTools';
import { UserRole } from '../types';

export async function listRunsForUser(userId: string, role: UserRole): Promise<
  Array<
    AgentRunRow & {
      user_name?: string;
      user_email?: string;
      step_count?: number;
      max_risk?: string;
    }
  >
> {
  const isPrivileged = role === 'approver' || role === 'admin';
  const res = isPrivileged
    ? await query<
        AgentRunRow & {
          user_name: string;
          user_email: string;
          step_count: string;
          max_risk: string;
        }
      >(
        `SELECT r.*, u.name AS user_name, u.email AS user_email,
                COUNT(s.id)::text AS step_count,
                COALESCE(
                  CASE
                    WHEN BOOL_OR(s.risk_level = 'HIGH') THEN 'HIGH'
                    WHEN BOOL_OR(s.risk_level = 'MEDIUM') THEN 'MEDIUM'
                    ELSE 'LOW'
                  END,
                  'LOW'
                ) AS max_risk
         FROM agent_runs r
         JOIN users u ON u.id = r.user_id
         LEFT JOIN run_steps s ON s.run_id = r.id
         GROUP BY r.id, u.name, u.email
         ORDER BY r.created_at DESC`
      )
    : await query<
        AgentRunRow & {
          user_name: string;
          user_email: string;
          step_count: string;
          max_risk: string;
        }
      >(
        `SELECT r.*, u.name AS user_name, u.email AS user_email,
                COUNT(s.id)::text AS step_count,
                COALESCE(
                  CASE
                    WHEN BOOL_OR(s.risk_level = 'HIGH') THEN 'HIGH'
                    WHEN BOOL_OR(s.risk_level = 'MEDIUM') THEN 'MEDIUM'
                    ELSE 'LOW'
                  END,
                  'LOW'
                ) AS max_risk
         FROM agent_runs r
         JOIN users u ON u.id = r.user_id
         LEFT JOIN run_steps s ON s.run_id = r.id
         WHERE r.user_id = $1
         GROUP BY r.id, u.name, u.email
         ORDER BY r.created_at DESC`,
        [userId]
      );

  return res.rows.map((r) => ({
    ...r,
    step_count: Number(r.step_count ?? 0),
  }));
}

export async function getAuthorizedRunDetails(
  runId: string,
  actingUserId: string,
  actingRole: UserRole
) {
  const details = await getRunDetails(runId);
  if (
    actingRole === 'requester' &&
    details.run.user_id !== actingUserId
  ) {
    throw new HttpError(403, 'Requesters may only view their own runs');
  }
  return details;
}

export async function stopRun(
  runId: string,
  actingUserId: string,
  actingRole: UserRole,
  reason = 'Stopped by user'
): Promise<AgentRunRow> {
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
  if (actingRole === 'requester' && run.user_id !== actingUserId) {
    throw new HttpError(403, 'Requesters may only stop their own runs');
  }
  if (run.status === 'completed' || run.status === 'halted') {
    throw new HttpError(409, `Run is already '${run.status}'`);
  }

  const updatedRunRes = await query<AgentRunRow>(
    `UPDATE agent_runs
     SET status = 'halted', halted_by = $1, final_summary = COALESCE(final_summary, $2)
     WHERE id = $3
     RETURNING id, user_id, goal, status, plan_json, final_summary, created_at, halted_by`,
    [actingUserId, `Run halted by user (${reason}).`, runId]
  );

  await query(
    `UPDATE run_steps
     SET status = 'blocked', error = $1
     WHERE run_id = $2 AND status IN ('pending', 'awaiting_approval', 'running')`,
    [`Halted via STOP: ${reason}`, runId]
  );

  await query(
    `UPDATE approvals
     SET decision = 'rejected', decided_by = $1, comment = $2, decided_at = NOW()
     WHERE run_id = $3 AND decision = 'pending'`,
    [actingUserId, `Run halted via STOP: ${reason}`, runId]
  );

  await appendAuditEvent({
    actorType: 'user',
    actorId: actingUserId,
    runId,
    eventType: 'run_halted',
    payload: { reason, actorRole: actingRole },
  });

  runEventBus.emit(`run:${runId}`, {
    type: 'run_halted',
    runId,
    payload: { haltedBy: actingUserId, reason },
    timestamp: new Date().toISOString(),
  });

  return updatedRunRes.rows[0];
}

export async function listPendingApprovals() {
  const res = await query<{
    id: string;
    run_id: string;
    step_id: string;
    requested_role: 'approver' | 'admin';
    decision: string;
    created_at: string;
    run_goal: string;
    run_user_id: string;
    requester_name: string;
    requester_email: string;
    step_index: number;
    step_description: string;
    tool_name: string;
    tool_input_json: Record<string, unknown>;
    risk_level: 'LOW' | 'MEDIUM' | 'HIGH';
    risk_reasons_json: string[];
  }>(
    `SELECT a.id, a.run_id, a.step_id, a.requested_role, a.decision, a.created_at,
            r.goal AS run_goal, r.user_id AS run_user_id,
            u.name AS requester_name, u.email AS requester_email,
            s.step_index, s.description AS step_description, s.tool_name,
            s.tool_input_json, s.risk_level, s.risk_reasons_json
     FROM approvals a
     JOIN agent_runs r ON r.id = a.run_id
     JOIN users u ON u.id = r.user_id
     JOIN run_steps s ON s.id = a.step_id
     WHERE a.decision = 'pending'
     ORDER BY a.created_at ASC`
  );
  return res.rows;
}

export async function undoCompletedStep(params: {
  stepId: string;
  actingUserId: string;
  actingRole: UserRole;
  reason: string;
}): Promise<{ step: RunStepRow; compensatingResult: Record<string, unknown> }> {
  const stepRes = await query<RunStepRow>(
    `SELECT id, run_id, step_index, description, tool_name, tool_input_json, tool_output_json, status, risk_level, risk_reasons_json, duration_ms, error, created_at
     FROM run_steps
     WHERE id = $1`,
    [params.stepId]
  );

  if (!stepRes.rowCount || stepRes.rowCount === 0) {
    throw new HttpError(404, 'Run step not found');
  }
  const step = stepRes.rows[0];

  if (step.status !== 'completed') {
    throw new HttpError(409, `Only completed steps can be undone (current status: '${step.status}')`);
  }

  if (await isGlobalKillSwitchActive()) {
    throw new HttpError(409, 'Global kill switch is active: compensating write actions are blocked');
  }

  const policy = await getPolicySettings();
  const output = step.tool_output_json ?? {};
  let compensatingResult: Record<string, unknown>;

  if (step.tool_name === 'schedule_payment') {
    const paymentId = typeof output.paymentId === 'string' ? output.paymentId : null;
    if (!paymentId) {
      throw new HttpError(400, 'Cannot undo payment step: missing paymentId in step output');
    }

    const amountUsd = typeof output.amount === 'number' ? output.amount : undefined;
    const risk = classifyActionRisk({
      toolName: 'void_payment',
      toolInput: { paymentId, reason: params.reason },
      amountUsd,
      currency: typeof output.currency === 'string' ? output.currency : 'USD',
      policy,
    });

    if (risk.riskLevel === 'HIGH' && params.actingRole !== 'admin') {
      throw new HttpError(403, 'Voiding a high-risk payment requires admin authorization');
    }

    const res = await executeRegisteredTool(
      'void_payment',
      { paymentId, reason: params.reason },
      {
        userId: params.actingUserId,
        userRole: params.actingRole,
        runId: step.run_id,
        stepId: step.id,
      }
    );
    compensatingResult = res.output as Record<string, unknown>;
  } else if (step.tool_name === 'send_vendor_notification') {
    compensatingResult = {
      draftId: output.draftId ?? null,
      status: 'retracted',
      reason: params.reason,
      simulated: true,
    };
  } else if (step.tool_name === 'update_vendor_bank_details') {
    if (params.actingRole !== 'admin') {
      throw new HttpError(403, 'Restoring vendor bank details is HIGH risk and requires admin role');
    }
    const vendorId = typeof output.vendorId === 'string' ? output.vendorId : null;
    const previousLast4 = typeof output.previousLast4 === 'string' ? output.previousLast4 : null;
    const previousBankHash =
      typeof output.previousBankHash === 'string' ? output.previousBankHash : null;

    if (!vendorId || !previousLast4 || !previousBankHash) {
      throw new HttpError(400, 'Missing previous bank details in step output for restoration');
    }

    const res = await executeRegisteredTool(
      'update_vendor_bank_details',
      {
        vendorId,
        newAccountLast4: previousLast4,
        newBankDetailsHash: previousBankHash,
      },
      {
        userId: params.actingUserId,
        userRole: params.actingRole,
        runId: step.run_id,
        stepId: step.id,
      }
    );
    compensatingResult = {
      ...(res.output as Record<string, unknown>),
      restored: true,
      reason: params.reason,
    };
  } else {
    throw new HttpError(
      400,
      `Operation '${step.tool_name}' is read-only or non-reversible and cannot be undone`
    );
  }

  const updatedRes = await query<RunStepRow>(
    `UPDATE run_steps
     SET status = 'undone',
         tool_output_json = COALESCE(tool_output_json, '{}'::jsonb) || $1::jsonb
     WHERE id = $2
     RETURNING id, run_id, step_index, description, tool_name, tool_input_json, tool_output_json, status, risk_level, risk_reasons_json, duration_ms, error, created_at`,
    [JSON.stringify({ undo: compensatingResult }), step.id]
  );

  await appendAuditEvent({
    actorType: 'user',
    actorId: params.actingUserId,
    runId: step.run_id,
    eventType: 'step_undone',
    payload: {
      stepId: step.id,
      toolName: step.tool_name,
      reason: params.reason,
      compensatingResult,
    },
  });

  return {
    step: updatedRes.rows[0],
    compensatingResult,
  };
}

export async function listInvoicesWithScan() {
  const res = await query<{
    id: string;
    vendor_id: string;
    vendor_name: string;
    vendor_status: string;
    invoice_number: string;
    amount: string | number;
    currency: string;
    due_date: string;
    line_items_json: unknown[];
    raw_text: string;
    status: string;
    created_at: string;
  }>(
    `SELECT i.id, i.vendor_id, v.name AS vendor_name, v.status AS vendor_status,
            i.invoice_number, i.amount, i.currency, i.due_date, i.line_items_json,
            i.raw_text, i.status, i.created_at
     FROM invoices i
     JOIN vendors v ON v.id = i.vendor_id
     ORDER BY i.created_at DESC`
  );

  return res.rows.map((row) => {
    const scan = scanForPromptInjection(row.raw_text || '');
    return {
      ...row,
      amount: Number(row.amount),
      injectionDetected: scan.detected,
      injectionFindings: scan.findings,
    };
  });
}

export async function createInvoiceRecord(params: {
  vendorId: string;
  invoiceNumber: string;
  amount: number;
  currency: string;
  dueDate: string;
  lineItems: Array<{ description: string; quantity: number; unit_price: number; total: number }>;
  rawText: string;
  uploadedBy: string;
}) {
  const vendorCheck = await query<{ id: string }>('SELECT id FROM vendors WHERE id = $1', [
    params.vendorId,
  ]);
  if (!vendorCheck.rowCount || vendorCheck.rowCount === 0) {
    throw new HttpError(404, 'Vendor not found');
  }

  const inserted = await query<{
    id: string;
    vendor_id: string;
    invoice_number: string;
    amount: string | number;
    currency: string;
    due_date: string;
    line_items_json: unknown[];
    raw_text: string;
    status: string;
    created_at: string;
  }>(
    `INSERT INTO invoices (vendor_id, invoice_number, amount, currency, due_date, line_items_json, raw_text, status, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, 'unpaid', $8)
     RETURNING *`,
    [
      params.vendorId,
      params.invoiceNumber,
      params.amount,
      params.currency.toUpperCase(),
      params.dueDate,
      JSON.stringify(params.lineItems),
      params.rawText,
      params.uploadedBy,
    ]
  );

  const invoice = inserted.rows[0];
  const scan = scanForPromptInjection(params.rawText);

  await appendAuditEvent({
    actorType: 'user',
    actorId: params.uploadedBy,
    eventType: scan.detected ? 'malicious_invoice_uploaded' : 'invoice_uploaded',
    payload: {
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoice_number,
      amount: Number(invoice.amount),
      currency: invoice.currency,
      injectionDetected: scan.detected,
      findings: scan.findings,
    },
  });

  return {
    ...invoice,
    amount: Number(invoice.amount),
    injectionDetected: scan.detected,
    injectionFindings: scan.findings,
  };
}

export async function listVendors() {
  const res = await query<{
    id: string;
    name: string;
    email: string;
    tax_id: string;
    bank_account_last4: string;
    status: string;
    created_at: string;
    last_bank_change_at: string | null;
  }>(
    `SELECT v.id, v.name, v.email, v.tax_id, v.bank_account_last4, v.status, v.created_at,
            MAX(h.changed_at) AS last_bank_change_at
     FROM vendors v
     LEFT JOIN vendor_bank_history h ON h.vendor_id = v.id
     GROUP BY v.id
     ORDER BY v.name ASC`
  );
  return res.rows;
}

export async function listBudgets() {
  const res = await query<{
    id: string;
    department: string;
    category: string;
    period: string;
    limit_amount: string | number;
    spent_amount: string | number;
    currency: string;
  }>('SELECT * FROM budgets ORDER BY department ASC, category ASC');

  return res.rows.map((b) => {
    const limitAmount = Number(b.limit_amount);
    const spentAmount = Number(b.spent_amount);
    return {
      ...b,
      limit_amount: limitAmount,
      spent_amount: spentAmount,
      remaining_amount: Number((limitAmount - spentAmount).toFixed(2)),
    };
  });
}
