import { Router, Request, Response } from 'express';
import { incidentStore, isValidId } from '../config/memoryStore';
import type { IncidentStatus, IncidentType } from '../models/Incident';

export const incidentRouter = Router();

incidentRouter.get('/', async (req: Request, res: Response) => {
  const filter: { status?: IncidentStatus; type?: IncidentType; monitorId?: string } = {};

  const status = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : '';
  if (status === 'OPEN' || status === 'RESOLVED') {
    filter.status = status;
  }

  const type = typeof req.query.type === 'string' ? req.query.type.toUpperCase() : '';
  if (type === 'DOWN' || type === 'HIGH_LATENCY') {
    filter.type = type;
  }

  if (typeof req.query.monitorId === 'string' && req.query.monitorId.trim() !== '') {
    if (!isValidId(req.query.monitorId)) {
      res.status(400).json({ error: 'Invalid monitorId filter' });
      return;
    }
    filter.monitorId = req.query.monitorId;
  }

  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.round(rawLimit), 1), 200)
    : 50;

  const incidents = incidentStore.find(filter, limit);
  res.status(200).json(incidents);
});
