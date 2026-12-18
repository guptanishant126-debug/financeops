import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  createRunWithPlan,
  executeRun,
  runEventBus,
  RunStreamEvent,
  updateRunPlan,
} from '../agents/runOrchestrator';
import { planStepSchema } from '../agents/schemas';
import { appendAuditEvent } from '../security/auditService';
import {
  getAuthorizedRunDetails,
  listRunsForUser,
  stopRun,
  undoCompletedStep,
} from '../services/workflowService';
import { ToolAuditEntry } from '../tools/toolRunner';

export const createRunSchema = z.object({
  goal: z.string().trim().min(3, 'Goal must be at least 3 characters').max(2000),
  invoiceId: z.string().uuid().optional(),
  autoStart: z.boolean().optional().default(true),
});

export const updatePlanSchema = z.object({
  steps: z.array(planStepSchema).min(1).max(12),
});

export const stopRunSchema = z.object({
  reason: z.string().trim().min(2).max(500).optional(),
});

export const undoStepSchema = z.object({
  reason: z.string().trim().min(3, 'Undo reason is required').max(500),
});

function buildAuditHook(runIdFallback?: string) {
  return async (entry: ToolAuditEntry) => {
    await appendAuditEvent({
      actorType: 'agent',
      actorId: entry.actorId,
      runId: entry.runId ?? runIdFallback ?? null,
      eventType: entry.success ? 'tool_executed' : 'tool_failed',
      payload: {
        toolName: entry.toolName,
        actorRole: entry.actorRole,
        stepId: entry.stepId,
        durationMs: entry.durationMs,
        success: entry.success,
        ...(entry.error ? { error: entry.error } : {}),
      },
    });
  };
}

export async function createRunHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = req.user!;
    const shouldAutoStart = Boolean(req.body.autoStart);
    const result = await createRunWithPlan(
      {
        userId: user.sub,
        userRole: user.role,
        goal: req.body.goal,
        invoiceId: req.body.invoiceId,
        autoStart: false,
      },
      { onAudit: buildAuditHook() }
    );

    await appendAuditEvent({
      actorType: 'user',
      actorId: user.sub,
      runId: result.run.id,
      eventType: 'run_created',
      payload: {
        goal: result.run.goal,
        status: shouldAutoStart ? 'running' : result.run.status,
        stepCount: result.steps.length,
      },
    });

    if (shouldAutoStart) {
      void executeRun(
        result.run.id,
        { userId: user.sub, userRole: user.role },
        { onAudit: buildAuditHook(result.run.id) }
      ).catch((err) => {
        console.error('[runsController] Background execution failed:', err);
      });
      res.status(201).json({
        ...result,
        run: { ...result.run, status: 'running' },
      });
      return;
    }

    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

export async function listRunsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = req.user!;
    const runs = await listRunsForUser(user.sub, user.role);
    res.status(200).json({ runs });
  } catch (err) {
    next(err);
  }
}

export async function getRunHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = req.user!;
    const runId = String(req.params.id);
    const details = await getAuthorizedRunDetails(runId, user.sub, user.role);
    res.status(200).json(details);
  } catch (err) {
    next(err);
  }
}

export async function streamRunHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = req.user!;
    const runId = String(req.params.id);
    const details = await getAuthorizedRunDetails(runId, user.sub, user.role);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (eventName: string, data: unknown) => {
      res.write(`event: ${eventName}\n`);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    writeEvent('snapshot', details);

    const listener = (evt: RunStreamEvent) => {
      writeEvent(evt.type, evt);
    };

    const channel = `run:${runId}`;
    runEventBus.on(channel, listener);

    const heartbeat = setInterval(() => {
      res.write(': heartbeat\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(heartbeat);
      runEventBus.off(channel, listener);
      res.end();
    });
  } catch (err) {
    next(err);
  }
}

export async function stopRunHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = req.user!;
    const runId = String(req.params.id);
    const run = await stopRun(runId, user.sub, user.role, req.body?.reason);
    res.status(200).json({ run });
  } catch (err) {
    next(err);
  }
}

export async function updatePlanHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = req.user!;
    const runId = String(req.params.id);
    const updated = await updateRunPlan(runId, user.sub, req.body.steps);

    await appendAuditEvent({
      actorType: 'user',
      actorId: user.sub,
      runId,
      eventType: 'plan_updated',
      payload: { stepCount: updated.steps.length },
    });

    res.status(200).json(updated);
  } catch (err) {
    next(err);
  }
}

export async function rerunHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = req.user!;
    const runId = String(req.params.id);
    const details = await getAuthorizedRunDetails(runId, user.sub, user.role);

    if (
      details.run.status === 'awaiting_plan_confirmation' ||
      details.run.status === 'planning'
    ) {
      void executeRun(
        details.run.id,
        { userId: user.sub, userRole: user.role },
        { onAudit: buildAuditHook(details.run.id) }
      ).catch((err) => {
        console.error('[runsController] Background rerun failed:', err);
      });
      res.status(200).json({
        ...details,
        run: { ...details.run, status: 'running' },
      });
      return;
    }

    // Clone and run cleanly for completed/halted/failed runs
    const cloned = await createRunWithPlan(
      {
        userId: user.sub,
        userRole: user.role,
        goal: details.run.goal,
        autoStart: false,
      },
      { onAudit: buildAuditHook() }
    );

    void executeRun(
      cloned.run.id,
      { userId: user.sub, userRole: user.role },
      { onAudit: buildAuditHook(cloned.run.id) }
    ).catch((err) => {
      console.error('[runsController] Background cloned rerun failed:', err);
    });

    await appendAuditEvent({
      actorType: 'user',
      actorId: user.sub,
      runId: cloned.run.id,
      eventType: 'run_restarted',
      payload: { sourceRunId: details.run.id },
    });

    res.status(201).json({
      ...cloned,
      run: { ...cloned.run, status: 'running' },
    });
  } catch (err) {
    next(err);
  }
}

export async function undoStepHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = req.user!;
    const stepId = String(req.params.id);
    const result = await undoCompletedStep({
      stepId,
      actingUserId: user.sub,
      actingRole: user.role,
      reason: req.body.reason,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}
