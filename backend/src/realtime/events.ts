import type { IncidentType } from '../models/Incident';
import type { ILoadTestMetrics, LoadTestStatus } from '../models/LoadTestRun';
import type { MonitorStatus } from '../models/Monitor';

export const REALTIME_CHANNEL = 'api-sentinel:events';

export interface CheckCompletedPayload {
  monitorId: string;
  monitorName: string;
  status: MonitorStatus;
  isUp: boolean;
  isLatencyAnomaly: boolean;
  statusCode: number | null;
  latencyMs: number;
  errorReason: string | null;
  checkedAt: string;
}

export interface IncidentUpdatedPayload {
  action: 'OPENED' | 'RESOLVED';
  type: IncidentType;
  monitorId: string;
  monitorName: string;
  incidentId: string;
  durationSec: number | null;
  lastError: string | null;
  lastLatencyMs: number | null;
  baselineLatencyMs: number | null;
  timestamp: string;
}

export interface K6FinishedPayload {
  runId: string;
  targetUrl: string;
  status: LoadTestStatus;
  metrics: ILoadTestMetrics | null;
  errorMessage: string | null;
  completedAt: string;
}

export type RealtimeMessage =
  | { event: 'check:completed'; payload: CheckCompletedPayload }
  | { event: 'incident:updated'; payload: IncidentUpdatedPayload }
  | { event: 'k6:finished'; payload: K6FinishedPayload };
