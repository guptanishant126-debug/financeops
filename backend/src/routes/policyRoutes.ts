import { Router } from 'express';
import {
  getPolicyHandler,
  killSwitchHandler,
  killSwitchSchema,
  updatePolicyHandler,
} from '../controllers/policyController';
import { authenticateJwt } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { validateBody } from '../middleware/validate';

const router = Router();

router.get('/policy', authenticateJwt, getPolicyHandler);
router.put('/policy', authenticateJwt, requireRole('admin'), updatePolicyHandler);
router.post(
  '/admin/kill-switch',
  authenticateJwt,
  requireRole('admin'),
  validateBody(killSwitchSchema),
  killSwitchHandler
);

export default router;
