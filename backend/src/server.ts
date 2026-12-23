import fs from 'fs';
import http from 'http';
import path from 'path';
import express, { Request, Response } from 'express';
import cors from 'cors';
import { env } from './config/env';
import { isAllowedOrigin } from './config/security';
import { connectMongo, disconnectMongo, getMongoStatus } from './config/db';
import { seedDemoData } from './config/memoryStore';
import { disconnectRedis, redis } from './config/redis';
import {
  closeMonitorQueue,
  registerMonitorCheckHandler,
  syncMonitorSchedulers,
} from './queues/monitorQueue';
import { executeMonitorCheck } from './workers/monitorWorker';
import { monitorRouter } from './routes/monitors.routes';
import { incidentRouter } from './routes/incidents.routes';
import { loadTestRouter } from './routes/loadTests.routes';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { rateLimit } from './middleware/rateLimit';
import { securityHeaders } from './middleware/securityHeaders';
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

app.use(securityHeaders);
app.use(
  cors({
    origin: (origin, callback) => {
      callback(null, isAllowedOrigin(origin));
    },
  })
);
app.use(express.json());
app.use('/api', rateLimit({ windowMs: 60_000, max: 120 }));
app.use('/api/load-tests', rateLimit({ windowMs: 60_000, max: 10 }));

// Embedded target-demo-api endpoints so self-monitoring and load tests work in a single process
let flakyFail = false;
let slowDelayMs = 1200;

app.get('/demo/healthy', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    endpoint: 'healthy',
    timestamp: new Date().toISOString(),
  });
});

app.get('/demo/flaky', (_req: Request, res: Response) => {
  if (flakyFail) {
    res.status(500).json({
      status: 'error',
      endpoint: 'flaky',
      message: 'Simulated service outage',
      timestamp: new Date().toISOString(),
    });
    return;
  }

  res.status(200).json({
    status: 'ok',
    endpoint: 'flaky',
    timestamp: new Date().toISOString(),
  });
});

app.get('/demo/slow', async (req: Request, res: Response) => {
  const requestedDelay = Number(req.query.delay);
  const rawDelay = Number.isFinite(requestedDelay) ? requestedDelay : slowDelayMs;
  const delayMs = Math.min(Math.max(Math.round(rawDelay), 0), 10000);

  await new Promise((resolve) => setTimeout(resolve, delayMs));

  res.status(200).json({
    status: 'ok',
    endpoint: 'slow',
    delayMs,
    timestamp: new Date().toISOString(),
  });
});

app.get('/demo/admin/state', (_req: Request, res: Response) => {
  res.status(200).json({
    flakyFail,
    slowDelayMs,
    uptimeSec: Math.round(process.uptime()),
  });
});

app.post('/demo/admin/fail', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { fail?: unknown };
  flakyFail = typeof body.fail === 'boolean' ? body.fail : true;
  res.status(200).json({ flakyFail });
});

app.post('/demo/admin/delay', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { delayMs?: unknown };
  const parsed = Number(body.delayMs);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10000) {
    res.status(400).json({ error: 'delayMs must be a number between 0 and 10000' });
    return;
  }
  slowDelayMs = Math.round(parsed);
  res.status(200).json({ slowDelayMs });
});

app.post('/demo/admin/reset', (_req: Request, res: Response) => {
  flakyFail = false;
  slowDelayMs = 1200;
  res.status(200).json({ flakyFail, slowDelayMs });
});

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
    mode: 'in-memory',
    mongo: mongoStatus,
    redis: redisStatus,
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/monitors', monitorRouter);
app.use('/api/incidents', incidentRouter);
app.use('/api/load-tests', loadTestRouter);

// Serve built Angular dashboard from the same Express server on port 3000
const frontendDistDir = path.resolve(__dirname, '..', '..', 'frontend', 'dist', 'frontend', 'browser');
if (fs.existsSync(frontendDistDir)) {
  app.use(express.static(frontendDistDir));
  app.get('/{*splat}', (req: Request, res: Response, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/demo/') || req.path.startsWith('/socket.io')) {
      next();
      return;
    }
    res.sendFile(path.join(frontendDistDir, 'index.html'));
  });
}

app.use(notFoundHandler);
app.use(errorHandler);

const server = http.createServer(app);
initSocketServer(server);

async function bootstrap(): Promise<void> {
  await connectMongo();
  await redis.ping();
  seedDemoData(env.PORT);
  registerMonitorCheckHandler(executeMonitorCheck);
  await startRealtimeSubscriber((message) => {
    broadcastRealtimeEvent(message);
  });
  await syncMonitorSchedulers();

  server.listen(env.PORT, '127.0.0.1', () => {
    console.log(`[API] Listening on http://127.0.0.1:${env.PORT}`);
    if (fs.existsSync(frontendDistDir)) {
      console.log(`[UI] Serving Angular dashboard from ${frontendDistDir}`);
    }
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
