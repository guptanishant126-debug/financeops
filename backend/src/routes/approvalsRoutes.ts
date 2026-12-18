import { Router } from 'express';
import {
  decideApprovalHandler,
  decideApprovalSchema,
  listPendingApprovalsHandler,
} from '../controllers/approvalsController';
import { authenticateJwt } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { validateBody } from '../middleware/validate';

const router = Router();

router.get(
  '/pending',
  authenticateJwt,
  requireRole('approver', 'admin'),
  listPendingApprovalsHandler
);

router.post(
  '/:id/decide',
  authenticateJwt,
  requireRole('approver', 'admin'),
  validateBody(decideApprovalSchema),
  decideApprovalHandler
);

export default router;
