import { NextFunction, Request, Response } from 'express';
import { UserRole } from '../types';

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: 'Forbidden: insufficient role permissions',
        requiredRoles: allowedRoles,
        currentRole: req.user.role,
      });
      return;
    }

    next();
  };
}

/**
 * Enforces separation of duties: a user may never approve/decide on a run they created.
 */
export function assertSeparationOfDuties(runOwnerId: string, actingUserId: string): boolean {
  return runOwnerId !== actingUserId;
}
