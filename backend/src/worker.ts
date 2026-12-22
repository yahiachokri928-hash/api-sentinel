import { connectMongo, disconnectMongo } from './config/db';
import { disconnectRedis } from './config/redis';
import { closeMonitorQueue } from './queues/monitorQueue';
import { closeRealtimePublisher } from './realtime/pubsub';
import { createMonitorWorker } from './workers/monitorWorker';

async function bootstrap(): Promise<void> {
  await connectMongo();
  const worker = createMonitorWorker();

  console.log('[Worker] Listening for API monitoring jobs...');

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[Worker] Received ${signal}, shutting down...`);
    try {
      await worker.close();
      await Promise.allSettled([
        closeMonitorQueue(),
        closeRealtimePublisher(),
        disconnectMongo(),
        disconnectRedis(),
      ]);
      process.exit(0);
    } catch (err) {
      console.error('[Worker] Shutdown error:', err);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('[Worker] Failed to start:', err);
  process.exit(1);
});
