// MOCKED — in-memory Redis stub (Redis unavailable in this runtime)
const store = new Map<string, string>();

export function getBullConnectionOptions() {
  return {
    host: '127.0.0.1',
    port: 6379,
    maxRetriesPerRequest: null as null,
  };
}

export const redis = {
  status: 'ready' as const,
  async ping(): Promise<string> {
    return 'PONG';
  },
  async get(key: string): Promise<string | null> {
    return store.get(key) ?? null;
  },
  async set(key: string, value: string): Promise<'OK'> {
    store.set(key, value);
    return 'OK';
  },
  async del(key: string): Promise<number> {
    return store.delete(key) ? 1 : 0;
  },
  async incr(key: string): Promise<number> {
    const next = Number(store.get(key) || 0) + 1;
    store.set(key, String(next));
    return next;
  },
  on(_event: string, _listener: (...args: unknown[]) => void): void {
    // no-op in memory stub
  },
};

export async function disconnectRedis(): Promise<void> {
  console.log('[Redis] In-memory stub closed');
}
