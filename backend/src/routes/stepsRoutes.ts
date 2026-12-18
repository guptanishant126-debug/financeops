import { Router } from 'express';
import { undoStepHandler, undoStepSchema } from '../controllers/runsController';
import { authenticateJwt } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { validateBody } from '../middleware/validate';

const router = Router();

router.post(
  '/:id/undo',
  authenticateJwt,
  requireRole('approver', 'admin'),
  validateBody(undoStepSchema),
  undoStepHandler
);

export default router;
