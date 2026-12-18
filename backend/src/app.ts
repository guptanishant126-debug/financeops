import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import approvalsRoutes from './routes/approvalsRoutes';
import auditRoutes from './routes/auditRoutes';
import authRoutes from './routes/authRoutes';
import financeRoutes from './routes/financeRoutes';
import healthRoutes from './routes/healthRoutes';
import policyRoutes from './routes/policyRoutes';
import runsRoutes from './routes/runsRoutes';
import stepsRoutes from './routes/stepsRoutes';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet());

  const allowedOrigins = env.FRONTEND_URL.split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalizedOrigin = origin.replace(/\/+$/, '');
        if (allowedOrigins.includes(normalizedOrigin)) {
          callback(null, true);
          return;
        }
        callback(new Error(`Origin '${origin}' not allowed by CORS policy`));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));

  const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 1000,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => env.NODE_ENV === 'test' || req.path === '/health',
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts, please try again later.' },
    skip: () => env.NODE_ENV === 'test',
  });

  app.use(globalLimiter);
  app.use('/', healthRoutes);
  app.use('/auth', authLimiter, authRoutes);
  app.use('/runs', runsRoutes);
  app.use('/approvals', approvalsRoutes);
  app.use('/steps', stepsRoutes);
  app.use('/audit', auditRoutes);
  app.use('/', financeRoutes);
  app.use('/', policyRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
