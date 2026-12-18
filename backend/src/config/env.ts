import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().optional().default(''),
  DIRECT_URL: z.string().optional().default(''),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters').optional(),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  FRONTEND_URL: z.string().default('http://localhost:5173'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const rawEnv = parsed.data;

const jwtSecret =
  rawEnv.JWT_SECRET ??
  (rawEnv.NODE_ENV === 'test'
    ? 'test-only-jwt-secret-key-at-least-32-chars'
    : undefined);

if (!jwtSecret) {
  console.error('Missing required JWT_SECRET environment variable.');
  process.exit(1);
}

export const env = {
  ...rawEnv,
  JWT_SECRET: jwtSecret,
};
