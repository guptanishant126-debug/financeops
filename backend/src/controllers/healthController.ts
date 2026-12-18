import { Request, Response } from 'express';
import { checkDatabaseHealth } from '../config/database';
import { env } from '../config/env';

export async function healthHandler(_req: Request, res: Response): Promise<void> {
  const db = await checkDatabaseHealth();
  const statusCode = db.ok ? 200 : 503;

  res.status(statusCode).json({
    status: db.ok ? 'healthy' : 'degraded',
    service: 'finance-ops-guardian-backend',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    database: {
      connected: db.ok,
      latencyMs: db.latencyMs,
      ...(db.ok ? {} : { error: db.error }),
    },
  });
}
