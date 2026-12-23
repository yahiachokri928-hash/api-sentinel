import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGO_URI: z.string().default('mongodb://127.0.0.1:27017/api-sentinel'),
  REDIS_URL: z.string().default('redis://127.0.0.1:6379'),
  SMTP_HOST: z.string().min(1).default('127.0.0.1'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  ALERT_FROM: z.string().email().default('alerts@api-sentinel.local'),
  ALERT_TO: z.string().email().default('dev@api-sentinel.local'),
  ALLOW_LOCAL_TARGETS: z
    .enum(['true', 'false'])
    .default('true')
    .transform((val) => val === 'true'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.issues);
  process.exit(1);
}

export const env = parsed.data;
