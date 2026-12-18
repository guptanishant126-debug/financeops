import { Router } from 'express';
import {
  createRunHandler,
  createRunSchema,
  getRunHandler,
  listRunsHandler,
  rerunHandler,
  stopRunHandler,
  stopRunSchema,
  streamRunHandler,
  updatePlanHandler,
  updatePlanSchema,
} from '../controllers/runsController';
import { authenticateJwt, authenticateSseJwt } from '../middleware/auth';
import { validateBody } from '../middleware/validate';

const router = Router();

router.post('/', authenticateJwt, validateBody(createRunSchema), createRunHandler);
router.get('/', authenticateJwt, listRunsHandler);
router.get('/:id', authenticateJwt, getRunHandler);
router.get('/:id/stream', authenticateSseJwt, streamRunHandler);
router.post('/:id/stop', authenticateJwt, validateBody(stopRunSchema), stopRunHandler);
router.patch('/:id/plan', authenticateJwt, validateBody(updatePlanSchema), updatePlanHandler);
router.post('/:id/rerun', authenticateJwt, rerunHandler);

export default router;
