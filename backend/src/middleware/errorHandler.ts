import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env';
import {
  KillSwitchActiveError,
  ToolAuthorizationError,
  ToolValidationError,
} from '../tools/toolRunner';

export class HttpError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'HttpError';
  }
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ error: 'Route not found' });
}

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof HttpError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }

  if (err instanceof ToolValidationError || err instanceof ZodError) {
    res.status(400).json({
      error: err instanceof ZodError ? 'Validation failed' : err.message,
    });
    return;
  }

  if (err instanceof ToolAuthorizationError) {
    res.status(403).json({ error: err.message });
    return;
  }

  if (err instanceof KillSwitchActiveError) {
    res.status(409).json({ error: err.message });
    return;
  }

  console.error('[error]', err.message);
  res.status(500).json({
    error: env.NODE_ENV === 'production' ? 'Internal server error' : err.message,
  });
}
