import { z } from 'zod';

const httpUrlSchema = z
  .string()
  .trim()
  .url('Must be a valid URL')
  .refine(
    (val) => val.startsWith('http://') || val.startsWith('https://'),
    'URL must start with http:// or https://'
  );

export const createLoadTestSchema = z
  .object({
    monitorId: z.string().trim().min(1).optional(),
    targetUrl: httpUrlSchema.optional(),
    vus: z.coerce.number().int().min(1).max(100).default(10),
    durationSec: z.coerce.number().int().min(5).max(60).default(10),
  })
  .refine((data) => Boolean(data.monitorId || data.targetUrl), {
    message: 'Either monitorId or targetUrl is required',
  });
