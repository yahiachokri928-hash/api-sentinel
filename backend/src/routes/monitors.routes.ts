import { Router, Request, Response } from 'express';
import {
  checkResultStore,
  isValidId,
  monitorStore,
} from '../config/memoryStore';
import {
  createMonitorSchema,
  toggleMonitorSchema,
  updateMonitorSchema,
} from '../validators/monitor.validator';
import { assertSafeTargetUrl } from '../utils/ssrfGuard';
import {
  scheduleMonitor,
  triggerImmediateCheck,
  unscheduleMonitor,
} from '../queues/monitorQueue';

export const monitorRouter = Router();

function getParamId(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? raw[0] : raw;
}

monitorRouter.post('/', async (req: Request, res: Response) => {
  const data = createMonitorSchema.parse(req.body);
  await assertSafeTargetUrl(data.url);

  const monitor = monitorStore.create(data);

  if (monitor.isActive) {
    await scheduleMonitor(monitor._id, monitor.intervalSec);
    await triggerImmediateCheck(monitor._id);
  }

  res.status(201).json(monitor);
});

monitorRouter.get('/', async (_req: Request, res: Response) => {
  const monitors = monitorStore.findAll();
  res.status(200).json(monitors);
});

monitorRouter.get('/:id', async (req: Request, res: Response) => {
  const id = getParamId(req);
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid monitor ID' });
    return;
  }

  const monitor = monitorStore.findById(id);
  if (!monitor) {
    res.status(404).json({ error: 'Monitor not found' });
    return;
  }

  res.status(200).json(monitor);
});

monitorRouter.get('/:id/checks', async (req: Request, res: Response) => {
  const id = getParamId(req);
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid monitor ID' });
    return;
  }

  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.round(rawLimit), 1), 200)
    : 20;

  const checks = checkResultStore.findByMonitor(id, limit);
  res.status(200).json(checks);
});

monitorRouter.post('/:id/check', async (req: Request, res: Response) => {
  const id = getParamId(req);
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid monitor ID' });
    return;
  }

  const monitor = monitorStore.findById(id);
  if (!monitor) {
    res.status(404).json({ error: 'Monitor not found' });
    return;
  }

  if (!monitor.isActive) {
    res.status(409).json({ error: 'Cannot run manual check on a paused monitor' });
    return;
  }

  await triggerImmediateCheck(id);
  res.status(202).json({ queued: true, monitorId: id });
});

monitorRouter.patch('/:id', async (req: Request, res: Response) => {
  const id = getParamId(req);
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid monitor ID' });
    return;
  }

  const data = updateMonitorSchema.parse(req.body);
  if (data.url) {
    await assertSafeTargetUrl(data.url);
  }

  const monitor = monitorStore.update(id, data);
  if (!monitor) {
    res.status(404).json({ error: 'Monitor not found' });
    return;
  }

  if (monitor.isActive) {
    await scheduleMonitor(id, monitor.intervalSec);
  } else {
    await unscheduleMonitor(id);
  }

  res.status(200).json(monitor);
});

monitorRouter.patch('/:id/toggle', async (req: Request, res: Response) => {
  const id = getParamId(req);
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid monitor ID' });
    return;
  }

  const body = toggleMonitorSchema.parse(req.body ?? {});
  const existing = monitorStore.findById(id);
  if (!existing) {
    res.status(404).json({ error: 'Monitor not found' });
    return;
  }

  const nextActive = typeof body.isActive === 'boolean' ? body.isActive : !existing.isActive;
  const updated = monitorStore.update(id, { isActive: nextActive })!;

  if (updated.isActive) {
    await scheduleMonitor(id, updated.intervalSec);
  } else {
    await unscheduleMonitor(id);
  }

  res.status(200).json(updated);
});

monitorRouter.delete('/:id', async (req: Request, res: Response) => {
  const id = getParamId(req);
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid monitor ID' });
    return;
  }

  const deleted = monitorStore.delete(id);
  if (!deleted) {
    res.status(404).json({ error: 'Monitor not found' });
    return;
  }

  await unscheduleMonitor(id);
  res.status(200).json({ deleted: true, id });
});
