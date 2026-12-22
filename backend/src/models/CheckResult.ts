export interface ICheckResult {
  monitorId: string;
  statusCode: number | null;
  latencyMs: number;
  isUp: boolean;
  isLatencyAnomaly: boolean;
  errorReason: string | null;
  checkedAt: Date;
}
