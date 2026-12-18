import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { decideApproval } from '../agents/runOrchestrator';
import { appendAuditEvent } from '../security/auditService';
import { listPendingApprovals } from '../services/workflowService';
import { ToolAuditEntry } from '../tools/toolRunner';

export const decideApprovalSchema = z.object({
  decision: z.enum(['approved', 'rejected', 'edited_approved']),
  comment: z.string().trim().max(1000).optional(),
  editedInput: z.record(z.unknown()).optional(),
});

export async function listPendingApprovalsHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const approvals = await listPendingApprovals();
    res.status(200).json({ approvals });
  } catch (err) {
    next(err);
  }
}

export async function decideApprovalHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = req.user!;
    const approvalId = String(req.params.id);
    const result = await decideApproval(
      {
        approvalId,
        deciderId: user.sub,
        deciderRole: user.role,
        decision: req.body.decision,
        comment: req.body.comment,
        editedInput: req.body.editedInput,
      },
      {
        onAudit: async (entry: ToolAuditEntry) => {
          await appendAuditEvent({
            actorType: 'agent',
            actorId: entry.actorId,
            runId: entry.runId ?? null,
            eventType: entry.success ? 'tool_executed' : 'tool_failed',
            payload: {
              toolName: entry.toolName,
              stepId: entry.stepId,
              durationMs: entry.durationMs,
              success: entry.success,
              ...(entry.error ? { error: entry.error } : {}),
            },
          });
        },
      }
    );

    await appendAuditEvent({
      actorType: 'user',
      actorId: user.sub,
      runId: result.approval.run_id,
      eventType: 'approval_decided',
      payload: {
        approvalId: result.approval.id,
        stepId: result.approval.step_id,
        decision: result.approval.decision,
        comment: result.approval.comment,
        runStatusAfter: result.runStatus,
      },
    });

    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}
