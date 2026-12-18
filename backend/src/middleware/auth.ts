import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { AuthTokenPayload } from '../types';

function extractToken(req: Request, allowQueryToken: boolean): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) return token;
  }
  if (allowQueryToken && typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

function verifyTokenIntoRequest(req: Request, res: Response, next: NextFunction, allowQueryToken: boolean): void {
  const token = extractToken(req, allowQueryToken);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as AuthTokenPayload;
    if (!decoded.sub || !decoded.role || !decoded.email) {
      res.status(401).json({ error: 'Invalid token payload' });
      return;
    }
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
}

export function authenticateJwt(req: Request, res: Response, next: NextFunction): void {
  verifyTokenIntoRequest(req, res, next, false);
}

export function authenticateSseJwt(req: Request, res: Response, next: NextFunction): void {
  verifyTokenIntoRequest(req, res, next, true);
}
