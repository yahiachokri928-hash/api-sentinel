import { Router, Request, Response } from 'express';
import { isValidId, loadTestStore, monitorStore } from '../config/memoryStore';
import { createLoadTestSchema } from '../validators/loadTest.validator';
import { assertSafeTargetUrl } from '../utils/ssrfGuard';
import {
  canStartLoadTest,
  getActiveLoadTestCount,
  startK6Run,
} from '../services/k6Service';

export const loadTestRouter = Router();

function getParamId(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? raw[0] : raw;
}

loadTestRouter.post('/', async (req: Request, res: Response) => {
  const data = createLoadTestSchema.parse(req.body);

  let resolvedMonitorId: string | null = null;
  let targetUrl = data.targetUrl ?? '';

  if (data.monitorId) {
    if (!isValidId(data.monitorId)) {
      res.status(400).json({ error: 'Invalid monitorId' });
      return;
    }

    const monitor = monitorStore.findById(data.monitorId);
    if (!monitor) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }

    resolvedMonitorId = monitor._id;
    if (!targetUrl) {
      targetUrl = monitor.url;
    }
  }

  await assertSafeTargetUrl(targetUrl);

  if (!canStartLoadTest()) {
    res.status(429).json({
      error: `Too many concurrent load tests (${getActiveLoadTestCount()} running). Try again shortly.`,
    });
    return;
  }

  const run = loadTestStore.create({
    monitorId: resolvedMonitorId,
    targetUrl,
    vus: data.vus,
    durationSec: data.durationSec,
    status: 'RUNNING',
    startedAt: new Date(),
  });

  startK6Run(run._id, targetUrl, data.vus, data.durationSec);
  res.status(202).json(run);
});

loadTestRouter.get('/', async (req: Request, res: Response) => {
  const filter: { monitorId?: string } = {};

  if (typeof req.query.monitorId === 'string' && req.query.monitorId.trim() !== '') {
    if (!isValidId(req.query.monitorId)) {
      res.status(400).json({ error: 'Invalid monitorId filter' });
      return;
    }
    filter.monitorId = req.query.monitorId;
  }

  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.round(rawLimit), 1), 100)
    : 30;

  const runs = loadTestStore.find(filter, limit);
  res.status(200).json(runs);
});

loadTestRouter.get('/:id', async (req: Request, res: Response) => {
  const id = getParamId(req);
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid load test ID' });
    return;
  }

  const run = loadTestStore.findByIdPopulated(id);
  if (!run) {
    res.status(404).json({ error: 'Load test run not found' });
    return;
  }

  res.status(200).json(run);
});

loadTestRouter.delete('/:id', async (req: Request, res: Response) => {
  const id = getParamId(req);
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid load test ID' });
    return;
  }

  const existing = loadTestStore.findById(id);
  if (!existing) {
    res.status(404).json({ error: 'Load test run not found' });
    return;
  }

  if (existing.status === 'RUNNING') {
    res.status(409).json({ error: 'Cannot delete a running load test' });
    return;
  }

  loadTestStore.delete(id);
  res.status(200).json({ deleted: true, id });
});
