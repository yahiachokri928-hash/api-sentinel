import express, { Request, Response } from 'express';
import cors from 'cors';

const app = express();
const PORT = Number(process.env.PORT) || 4000;

let flakyFail = false;
let slowDelayMs = 1200;

app.use(cors());
app.use(express.json());

app.get('/healthy', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    endpoint: 'healthy',
    timestamp: new Date().toISOString(),
  });
});

app.get('/flaky', (_req: Request, res: Response) => {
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

app.get('/slow', async (req: Request, res: Response) => {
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

app.get('/admin/state', (_req: Request, res: Response) => {
  res.status(200).json({
    flakyFail,
    slowDelayMs,
    uptimeSec: Math.round(process.uptime()),
  });
});

app.post('/admin/fail', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { fail?: unknown };
  flakyFail = typeof body.fail === 'boolean' ? body.fail : true;
  res.status(200).json({ flakyFail });
});

app.post('/admin/delay', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { delayMs?: unknown };
  const parsed = Number(body.delayMs);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10000) {
    res.status(400).json({ error: 'delayMs must be a number between 0 and 10000' });
    return;
  }
  slowDelayMs = Math.round(parsed);
  res.status(200).json({ slowDelayMs });
});

app.post('/admin/reset', (_req: Request, res: Response) => {
  flakyFail = false;
  slowDelayMs = 1200;
  res.status(200).json({ flakyFail, slowDelayMs });
});

app.listen(PORT, () => {
  console.log(`[Demo API] Listening on http://127.0.0.1:${PORT}`);
});
