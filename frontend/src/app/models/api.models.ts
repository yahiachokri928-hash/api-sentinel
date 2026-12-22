export type HttpMethod = 'GET' | 'HEAD' | 'POST';
export type MonitorStatus = 'PENDING' | 'UP' | 'DOWN' | 'DEGRADED';
export type IncidentType = 'DOWN' | 'HIGH_LATENCY';
export type IncidentStatus = 'OPEN' | 'RESOLVED';
export type LoadTestStatus = 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface Monitor {
  _id: string;
  name: string;
  url: string;
  method: HttpMethod;
  expectedStatus: number;
  intervalSec: number;
  timeoutMs: number;
  failureThreshold: number;
  latencyMultiplier: number;
  isActive: boolean;
  status: MonitorStatus;
  consecutiveFailures: number;
  consecutiveLatencySpikes: number;
  lastCheckedAt: string | null;
  lastLatencyMs: number | null;
  lastStatusCode: number | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMonitorPayload {
  name: string;
  url: string;
  method: HttpMethod;
  expectedStatus: number;
  intervalSec: number;
  timeoutMs: number;
  failureThreshold: number;
  latencyMultiplier: number;
  isActive: boolean;
}

export interface CheckResult {
  _id: string;
  monitorId: string;
  statusCode: number | null;
  latencyMs: number;
  isUp: boolean;
  isLatencyAnomaly: boolean;
  errorReason: string | null;
  checkedAt: string;
}

export interface MonitorRef {
  _id: string;
  name: string;
  url: string;
  status: MonitorStatus;
}

export interface Incident {
  _id: string;
  monitorId: MonitorRef | string;
  type: IncidentType;
  status: IncidentStatus;
  startedAt: string;
  resolvedAt: string | null;
  durationSec: number | null;
  failureCount: number;
  lastError: string | null;
  lastLatencyMs: number | null;
  baselineLatencyMs: number | null;
}

export interface LoadTestMetrics {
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

export interface LoadTestRun {
  _id: string;
  monitorId: MonitorRef | string | null;
  targetUrl: string;
  vus: number;
  durationSec: number;
  status: LoadTestStatus;
  startedAt: string;
  completedAt: string | null;
  metrics: LoadTestMetrics | null;
  errorMessage: string | null;
}

export interface CreateLoadTestPayload {
  monitorId?: string;
  targetUrl?: string;
  vus: number;
  durationSec: number;
}

export interface CheckCompletedEvent {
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

export interface IncidentUpdatedEvent {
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

export interface K6FinishedEvent {
  runId: string;
  targetUrl: string;
  status: LoadTestStatus;
  metrics: LoadTestMetrics | null;
  errorMessage: string | null;
  completedAt: string;
}

export interface ToastNotice {
  id: number;
  kind: 'danger' | 'warning' | 'success' | 'info';
  title: string;
  message: string;
}
