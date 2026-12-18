import { NextFunction, Request, Response } from 'express';
import {
  exportAuditCsv,
  listAuditEvents,
  verifyAuditChain,
} from '../security/auditService';

export async function listAuditHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const events = await listAuditEvents({
      runId: typeof req.query.runId === 'string' ? req.query.runId : undefined,
      eventType: typeof req.query.eventType === 'string' ? req.query.eventType : undefined,
      actorId: typeof req.query.actorId === 'string' ? req.query.actorId : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });
    res.status(200).json({ events });
  } catch (err) {
    next(err);
  }
}

export async function verifyAuditHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const verification = await verifyAuditChain();
    res.status(200).json(verification);
  } catch (err) {
    next(err);
  }
}

export async function exportAuditHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const csv = await exportAuditCsv({
      runId: typeof req.query.runId === 'string' ? req.query.runId : undefined,
      eventType: typeof req.query.eventType === 'string' ? req.query.eventType : undefined,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="finance-ops-audit-log.csv"');
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
}
