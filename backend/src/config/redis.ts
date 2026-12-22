import IORedis from 'ioredis';
import { env } from './env';

export function getBullConnectionOptions() {
  const parsed = new URL(env.REDIS_URL);
  const dbSegment = parsed.pathname.replace('/', '');

  return {
    host: parsed.hostname || '127.0.0.1',
    port: parsed.port ? Number(parsed.port) : 6379,
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(dbSegment ? { db: Number(dbSegment) } : {}),
    maxRetriesPerRequest: null as null,
  };
}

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
