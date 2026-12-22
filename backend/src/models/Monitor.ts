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
  lastCheckedAt: string | null;
  lastLatencyMs: number | null;
  lastStatusCode: number | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}
