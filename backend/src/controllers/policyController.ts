import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  getPolicySettings,
  policyUpdateSchema,
  setGlobalKillSwitch,
  updatePolicySettings,
} from '../policies/policyService';
import { appendAuditEvent } from '../security/auditService';

export const killSwitchSchema = z.object({
  enabled: z.boolean(),
});

export async function getPolicyHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const policy = await getPolicySettings();
    res.status(200).json({ policy });
  } catch (err) {
    next(err);
  }
}

export async function updatePolicyHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = policyUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message,
        })),
      });
      return;
    }

    const policy = await updatePolicySettings(parsed.data);
    await appendAuditEvent({
      actorType: 'user',
      actorId: req.user?.sub ?? 'system',
      eventType: 'policy_updated',
      payload: { updates: parsed.data },
    });
    res.status(200).json({ policy });
  } catch (err) {
    if (err instanceof Error && err.message.includes('strictly less')) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
}

export async function killSwitchHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const policy = await setGlobalKillSwitch(req.body.enabled);
    await appendAuditEvent({
      actorType: 'user',
      actorId: req.user?.sub ?? 'system',
      eventType: 'kill_switch_toggled',
      payload: { enabled: policy.global_kill_switch },
    });
    res.status(200).json({
      policy,
      message: policy.global_kill_switch
        ? 'Global kill switch ENABLED: all write operations blocked'
        : 'Global kill switch DISABLED: normal policy controls restored',
    });
  } catch (err) {
    next(err);
  }
}
