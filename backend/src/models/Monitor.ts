import { Schema, model } from 'mongoose';

export type HttpMethod = 'GET' | 'HEAD' | 'POST';
export type MonitorStatus = 'PENDING' | 'UP' | 'DOWN' | 'DEGRADED';

export interface IMonitor {
  name: string;
  url: string;
  method: HttpMethod;
  headers: Record<string, string>;
  expectedStatus: number;
  intervalSec: number;
  timeoutMs: number;
  failureThreshold: number;
  latencyMultiplier: number;
  isActive: boolean;
  status: MonitorStatus;
  consecutiveFailures: number;
  consecutiveLatencySpikes: number;
  lastCheckedAt: Date | null;
  lastLatencyMs: number | null;
  lastStatusCode: number | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const monitorSchema = new Schema<IMonitor>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    url: { type: String, required: true, trim: true },
    method: { type: String, enum: ['GET', 'HEAD', 'POST'], default: 'GET' },
    headers: { type: Map, of: String, default: {} },
    expectedStatus: { type: Number, default: 200, min: 100, max: 599 },
    intervalSec: { type: Number, default: 30, min: 10, max: 3600 },
    timeoutMs: { type: Number, default: 5000, min: 500, max: 30000 },
    failureThreshold: { type: Number, default: 3, min: 1, max: 10 },
    latencyMultiplier: { type: Number, default: 2.5, min: 1.5, max: 10 },
    isActive: { type: Boolean, default: true, index: true },
    status: { type: String, enum: ['PENDING', 'UP', 'DOWN', 'DEGRADED'], default: 'PENDING' },
    consecutiveFailures: { type: Number, default: 0, min: 0 },
    consecutiveLatencySpikes: { type: Number, default: 0, min: 0 },
    lastCheckedAt: { type: Date, default: null },
    lastLatencyMs: { type: Number, default: null },
    lastStatusCode: { type: Number, default: null },
    lastError: { type: String, default: null },
  },
  { timestamps: true }
);

export const Monitor = model<IMonitor>('Monitor', monitorSchema);
