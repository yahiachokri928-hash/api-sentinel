import { z } from 'zod';

const httpUrlSchema = z
  .string()
  .trim()
  .url('Must be a valid URL')
  .refine(
    (val) => val.startsWith('http://') || val.startsWith('https://'),
    'URL must start with http:// or https://'
  );

export const createMonitorSchema = z.object({
  name: z.string().trim().min(2).max(100),
  url: httpUrlSchema,
  method: z.enum(['GET', 'HEAD', 'POST']).default('GET'),
  headers: z.record(z.string(), z.string()).default({}),
  expectedStatus: z.number().int().min(100).max(599).default(200),
  intervalSec: z.number().int().min(10).max(3600).default(30),
  timeoutMs: z.number().int().min(500).max(30000).default(5000),
  failureThreshold: z.number().int().min(1).max(10).default(3),
  latencyMultiplier: z.number().min(1.5).max(10).default(2.5),
  isActive: z.boolean().default(true),
});

export const updateMonitorSchema = createMonitorSchema.partial();

export const toggleMonitorSchema = z
  .object({
    isActive: z.boolean().optional(),
  })
  .default({});
