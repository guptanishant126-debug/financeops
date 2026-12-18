import { Router } from 'express';
import {
  exportAuditHandler,
  listAuditHandler,
  verifyAuditHandler,
} from '../controllers/auditController';
import { authenticateJwt } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';

const router = Router();

router.get('/', authenticateJwt, requireRole('admin'), listAuditHandler);
router.get('/verify', authenticateJwt, requireRole('admin'), verifyAuditHandler);
router.get('/export', authenticateJwt, requireRole('admin'), exportAuditHandler);

export default router;
