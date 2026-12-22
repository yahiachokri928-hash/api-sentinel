import { Schema, model, Types } from 'mongoose';

export type IncidentType = 'DOWN' | 'HIGH_LATENCY';
export type IncidentStatus = 'OPEN' | 'RESOLVED';

export interface IIncident {
  monitorId: Types.ObjectId;
  type: IncidentType;
  status: IncidentStatus;
  startedAt: Date;
  resolvedAt: Date | null;
  durationSec: number | null;
  failureCount: number;
  lastError: string | null;
  lastLatencyMs: number | null;
  baselineLatencyMs: number | null;
  lastAlertSentAt: Date | null;
}

const incidentSchema = new Schema<IIncident>(
  {
    monitorId: { type: Schema.Types.ObjectId, ref: 'Monitor', required: true },
    type: { type: String, enum: ['DOWN', 'HIGH_LATENCY'], required: true },
    status: { type: String, enum: ['OPEN', 'RESOLVED'], default: 'OPEN' },
    startedAt: { type: Date, default: Date.now },
    resolvedAt: { type: Date, default: null },
    durationSec: { type: Number, default: null },
    failureCount: { type: Number, default: 1, min: 1 },
    lastError: { type: String, default: null },
    lastLatencyMs: { type: Number, default: null },
    baselineLatencyMs: { type: Number, default: null },
    lastAlertSentAt: { type: Date, default: null },
  },
  { timestamps: true }
);

incidentSchema.index({ monitorId: 1, type: 1, status: 1 });
incidentSchema.index({ startedAt: -1 });

export const Incident = model<IIncident>('Incident', incidentSchema);
