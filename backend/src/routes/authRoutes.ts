import { Router } from 'express';
import {
  listUsersHandler,
  loginHandler,
  loginSchema,
  meHandler,
  registerHandler,
  registerSchema,
  updateRoleSchema,
  updateUserRoleHandler,
} from '../controllers/authController';
import { authenticateJwt } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { validateBody } from '../middleware/validate';

const router = Router();

router.post('/register', validateBody(registerSchema), registerHandler);
router.post('/login', validateBody(loginSchema), loginHandler);
router.get('/me', authenticateJwt, meHandler);
router.get('/users', authenticateJwt, requireRole('admin'), listUsersHandler);
router.patch(
  '/users/:id/role',
  authenticateJwt,
  requireRole('admin'),
  validateBody(updateRoleSchema),
  updateUserRoleHandler
);

export default router;
