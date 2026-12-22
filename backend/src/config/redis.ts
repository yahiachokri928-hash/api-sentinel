import IORedis from 'ioredis';
import { env } from './env';

export const redis = new IORedis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
});

redis.on('connect', () => {
  console.log('[Redis] Connected');
});

redis.on('error', (err) => {
  console.error('[Redis] Error:', err.message);
});

export async function disconnectRedis(): Promise<void> {
  if (redis.status !== 'end' && redis.status !== 'close') {
    await redis.quit();
    console.log('[Redis] Disconnected');
  }
}
