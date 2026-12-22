import { connectMongo, disconnectMongo } from './config/db';
import { disconnectRedis } from './config/redis';
import {
  closeMonitorQueue,
  registerMonitorCheckHandler,
  syncMonitorSchedulers,
} from './queues/monitorQueue';
import { closeRealtimePublisher } from './realtime/pubsub';
import { executeMonitorCheck } from './workers/monitorWorker';

async function bootstrap(): Promise<void> {
  await connectMongo();
  registerMonitorCheckHandler(executeMonitorCheck);
  await syncMonitorSchedulers();

  console.log('[Worker] Listening for in-process API monitoring jobs...');

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[Worker] Received ${signal}, shutting down...`);
    try {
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
