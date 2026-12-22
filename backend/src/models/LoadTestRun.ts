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
  monitorId: string | null;
  targetUrl: string;
  vus: number;
  durationSec: number;
  status: LoadTestStatus;
  startedAt: Date;
  completedAt: Date | null;
  metrics: ILoadTestMetrics | null;
  errorMessage: string | null;
}
