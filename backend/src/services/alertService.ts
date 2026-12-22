export type AlertEventType = 'DOWN' | 'HIGH_LATENCY' | 'RECOVERED_DOWN' | 'RECOVERED_LATENCY';

export interface AlertPayload {
  event: AlertEventType;
  monitorName: string;
  monitorUrl: string;
  errorReason?: string | null;
  statusCode?: number | null;
  latencyMs?: number | null;
  baselineLatencyMs?: number | null;
  durationSec?: number | null;
  timestamp: Date;
}

// MOCKED — Mailpit/SMTP server is unavailable in this runtime; log alert events instead
export async function sendAlertEmail(payload: AlertPayload): Promise<boolean> {
  console.log(
    `[Alert] (simulated SMTP) ${payload.event} for "${payload.monitorName}" (${payload.monitorUrl})`
  );
  return true;
}
