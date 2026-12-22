import http from 'http';
import express from 'express';
import cors from 'cors';
import { env } from './config/env';
import { connectMongo, disconnectMongo, getMongoStatus } from './config/db';
import { disconnectRedis, redis } from './config/redis';
import { closeMonitorQueue, syncMonitorSchedulers } from './queues/monitorQueue';
import { monitorRouter } from './routes/monitors.routes';
import { incidentRouter } from './routes/incidents.routes';
import { loadTestRouter } from './routes/loadTests.routes';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import {
  closeRealtimePublisher,
  closeRealtimeSubscriber,
  startRealtimeSubscriber,
} from './realtime/pubsub';
import {
  broadcastRealtimeEvent,
  closeSocketServer,
  initSocketServer,
} from './realtime/socket';

const app = express();

app.use(cors());
app.use(express.json());

app.get('/api/health', async (_req, res) => {
  let redisStatus = 'down';
  try {
    const pong = await redis.ping();
    redisStatus = pong === 'PONG' ? 'up' : 'degraded';
  } catch {
    redisStatus = 'down';
  }

  const mongoStatus = getMongoStatus();
  const isHealthy = mongoStatus === 'connected' && redisStatus === 'up';

  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'ok' : 'degraded',
    service: 'api-sentinel-backend',
    mongo: mongoStatus,
    redis: redisStatus,
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/monitors', monitorRouter);
app.use('/api/incidents', incidentRouter);
app.use('/api/load-tests', loadTestRouter);

app.use(notFoundHandler);
app.use(errorHandler);

const server = http.createServer(app);
initSocketServer(server);

async function bootstrap(): Promise<void> {
  await connectMongo();
  await redis.ping();
  await syncMonitorSchedulers();
  await startRealtimeSubscriber((message) => {
    broadcastRealtimeEvent(message);
  });

  server.listen(env.PORT, () => {
    console.log(`[API] Listening on http://127.0.0.1:${env.PORT}`);
  });
}

async function shutdown(signal: string): Promise<void> {
  console.log(`[API] Received ${signal}, shutting down...`);
  try {
    await closeSocketServer();
    await Promise.allSettled([
      closeRealtimeSubscriber(),
      closeRealtimePublisher(),
      closeMonitorQueue(),
      disconnectMongo(),
      disconnectRedis(),
    ]);
    process.exit(0);
  } catch (err) {
    console.error('[API] Shutdown error:', err);
    process.exit(1);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

bootstrap().catch((err) => {
  console.error('[API] Failed to start:', err);
  process.exit(1);
});
