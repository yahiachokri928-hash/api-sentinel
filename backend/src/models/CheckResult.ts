import { Schema, model, Types } from 'mongoose';

export interface ICheckResult {
  monitorId: Types.ObjectId;
  statusCode: number | null;
  latencyMs: number;
  isUp: boolean;
  isLatencyAnomaly: boolean;
  errorReason: string | null;
  checkedAt: Date;
}

const checkResultSchema = new Schema<ICheckResult>(
  {
    monitorId: { type: Schema.Types.ObjectId, ref: 'Monitor', required: true },
    statusCode: { type: Number, default: null },
    latencyMs: { type: Number, required: true, min: 0 },
    isUp: { type: Boolean, required: true },
    isLatencyAnomaly: { type: Boolean, default: false },
    errorReason: { type: String, default: null },
    checkedAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

checkResultSchema.index({ monitorId: 1, checkedAt: -1 });
// TTL index: auto-delete raw checks older than 30 days
checkResultSchema.index({ checkedAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

export const CheckResult = model<ICheckResult>('CheckResult', checkResultSchema);
