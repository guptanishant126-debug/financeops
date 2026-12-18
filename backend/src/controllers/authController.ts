import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { appendAuditEvent } from '../security/auditService';
import {
  getUserById,
  listUsers,
  loginUser,
  registerUser,
  updateUserRole,
} from '../services/authService';

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Valid email is required'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password is too long'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

export async function registerHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await registerUser(req.body);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

export async function loginHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await loginUser(req.body);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function meHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const user = await getUserById(req.user.sub);
    res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
}

export const updateRoleSchema = z.object({
  role: z.enum(['requester', 'approver', 'admin']),
});

export async function listUsersHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const users = await listUsers();
    res.status(200).json({ users });
  } catch (err) {
    next(err);
  }
}

export async function updateUserRoleHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const updated = await updateUserRole(String(req.params.id), req.body.role);
    await appendAuditEvent({
      actorType: 'user',
      actorId: req.user!.sub,
      eventType: 'user_role_updated',
      payload: { targetUserId: updated.id, newRole: updated.role },
    });
    res.status(200).json({ user: updated });
  } catch (err) {
    next(err);
  }
}
