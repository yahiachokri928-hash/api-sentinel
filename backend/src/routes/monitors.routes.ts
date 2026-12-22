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

export const monitorRouter = Router();

function getParamId(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? raw[0] : raw;
}

monitorRouter.post('/', async (req: Request, res: Response) => {
  const data = createMonitorSchema.parse(req.body);
  await assertSafeTargetUrl(data.url);

  const monitor = await Monitor.create(data);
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

  await Promise.all([
    CheckResult.deleteMany({ monitorId: id }),
    Incident.deleteMany({ monitorId: id }),
  ]);

  res.status(200).json({ deleted: true, id });
});
