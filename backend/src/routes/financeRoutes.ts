import { Router } from 'express';
import {
  createInvoiceHandler,
  createInvoiceSchema,
  listBudgetsHandler,
  listInvoicesHandler,
  listVendorsHandler,
} from '../controllers/financeController';
import { authenticateJwt } from '../middleware/auth';
import { validateBody } from '../middleware/validate';

const router = Router();

router.get('/invoices', authenticateJwt, listInvoicesHandler);
router.post('/invoices', authenticateJwt, validateBody(createInvoiceSchema), createInvoiceHandler);
router.get('/vendors', authenticateJwt, listVendorsHandler);
router.get('/budgets', authenticateJwt, listBudgetsHandler);

export default router;
