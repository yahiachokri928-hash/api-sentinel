import { Schema, model, Types } from 'mongoose';

export type LoadTestStatus = 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface ILoadTestMetrics {
  totalRequests: number;
  rps: number;
  errorRate: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
}

export interface ILoadTestRun {
  monitorId: Types.ObjectId | null;
  targetUrl: string;
  vus: number;
  durationSec: number;
  status: LoadTestStatus;
  startedAt: Date;
  completedAt: Date | null;
  metrics: ILoadTestMetrics | null;
  errorMessage: string | null;
}

const loadTestMetricsSchema = new Schema<ILoadTestMetrics>(
  {
    totalRequests: { type: Number, required: true },
    rps: { type: Number, required: true },
    errorRate: { type: Number, required: true },
    avgMs: { type: Number, required: true },
    minMs: { type: Number, required: true },
    maxMs: { type: Number, required: true },
    p50Ms: { type: Number, required: true },
    p95Ms: { type: Number, required: true },
    p99Ms: { type: Number, required: true },
  },
  { _id: false }
);

const loadTestRunSchema = new Schema<ILoadTestRun>(
  {
    monitorId: { type: Schema.Types.ObjectId, ref: 'Monitor', default: null },
    targetUrl: { type: String, required: true, trim: true },
    vus: { type: Number, required: true, min: 1, max: 200 },
    durationSec: { type: Number, required: true, min: 5, max: 120 },
    status: { type: String, enum: ['RUNNING', 'COMPLETED', 'FAILED'], default: 'RUNNING' },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
    metrics: { type: loadTestMetricsSchema, default: null },
    errorMessage: { type: String, default: null },
  },
  { timestamps: true }
);

loadTestRunSchema.index({ startedAt: -1 });

export const LoadTestRun = model<ILoadTestRun>('LoadTestRun', loadTestRunSchema);
