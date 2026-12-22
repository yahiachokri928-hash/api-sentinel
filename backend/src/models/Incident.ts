export type IncidentType = 'DOWN' | 'HIGH_LATENCY';
export type IncidentStatus = 'OPEN' | 'RESOLVED';

export interface IIncident {
  monitorId: string;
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
