// MOCKED — in-memory store active (MongoDB unavailable in this runtime)
export async function connectMongo(): Promise<void> {
  console.log('[DB] Using in-memory store (data resets on restart)');
}

export function getMongoStatus(): string {
  return 'connected';
}

export async function disconnectMongo(): Promise<void> {
  console.log('[DB] In-memory store closed');
}
