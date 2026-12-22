import { Router, Request, Response } from 'express';
import { Types } from 'mongoose';
import { Monitor } from '../models/Monitor';
import { CheckResult } from '../models/CheckResult';
import { Incident } from '../models/Incident';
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

  const monitor = await Monitor.create(data);
  const id = monitor._id.toString();

  if (monitor.isActive) {
    await scheduleMonitor(id, monitor.intervalSec);
  }

  res.status(201).json(monitor);
});

monitorRouter.get('/', async (_req: Request, res: Response) => {
  const monitors = await Monitor.find().sort({ createdAt: -1 }).lean();
  res.status(200).json(monitors);
});

monitorRouter.get('/:id', async (req: Request, res: Response) => {
  const id = getParamId(req);
  if (!Types.ObjectId.isValid(id)) {
    res.status(400).json({ error: 'Invalid monitor ID' });
    return;
  }

  const monitor = await Monitor.findById(id).lean();
  if (!monitor) {
    res.status(404).json({ error: 'Monitor not found' });
    return;
  }

  res.status(200).json(monitor);
});

monitorRouter.get('/:id/checks', async (req: Request, res: Response) => {
  const id = getParamId(req);
  if (!Types.ObjectId.isValid(id)) {
    res.status(400).json({ error: 'Invalid monitor ID' });
    return;
  }

  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.round(rawLimit), 1), 200)
    : 20;

  const checks = await CheckResult.find({ monitorId: id })
    .sort({ checkedAt: -1 })
    .limit(limit)
    .lean();

  res.status(200).json(checks);
});

monitorRouter.post('/:id/check', async (req: Request, res: Response) => {
  const id = getParamId(req);
  if (!Types.ObjectId.isValid(id)) {
    res.status(400).json({ error: 'Invalid monitor ID' });
    return;
  }

  const monitor = await Monitor.findById(id, { _id: 1, isActive: 1 }).lean();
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
  if (!Types.ObjectId.isValid(id)) {
    res.status(400).json({ error: 'Invalid monitor ID' });
    return;
  }

  const data = updateMonitorSchema.parse(req.body);
  if (data.url) {
    await assertSafeTargetUrl(data.url);
  }

  const monitor = await Monitor.findByIdAndUpdate(id, data, {
    returnDocument: 'after',
    runValidators: true,
  }).lean();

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
  if (!Types.ObjectId.isValid(id)) {
    res.status(400).json({ error: 'Invalid monitor ID' });
    return;
  }

  const body = toggleMonitorSchema.parse(req.body ?? {});
  const existing = await Monitor.findById(id);
  if (!existing) {
    res.status(404).json({ error: 'Monitor not found' });
    return;
  }

  existing.isActive = typeof body.isActive === 'boolean' ? body.isActive : !existing.isActive;
  await existing.save();

  if (existing.isActive) {
    await scheduleMonitor(id, existing.intervalSec);
  } else {
    await unscheduleMonitor(id);
  }

  res.status(200).json(existing);
});

monitorRouter.delete('/:id', async (req: Request, res: Response) => {
  const id = getParamId(req);
  if (!Types.ObjectId.isValid(id)) {
    res.status(400).json({ error: 'Invalid monitor ID' });
    return;
  }

  const deleted = await Monitor.findByIdAndDelete(id).lean();
  if (!deleted) {
    res.status(404).json({ error: 'Monitor not found' });
    return;
  }

  await unscheduleMonitor(id);
  await Promise.all([
    CheckResult.deleteMany({ monitorId: id }),
    Incident.deleteMany({ monitorId: id }),
  ]);

  res.status(200).json({ deleted: true, id });
});
