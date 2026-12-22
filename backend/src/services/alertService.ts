import nodemailer from 'nodemailer';
import { env } from '../config/env';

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

const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: false,
});

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getSubject(payload: AlertPayload): string {
  switch (payload.event) {
    case 'DOWN':
      return `[DOWN] ${payload.monitorName} is unreachable`;
    case 'HIGH_LATENCY':
      return `[HIGH LATENCY] ${payload.monitorName} degraded (${payload.latencyMs ?? 0}ms)`;
    case 'RECOVERED_DOWN':
      return `[RECOVERED] ${payload.monitorName} is back UP`;
    case 'RECOVERED_LATENCY':
      return `[RECOVERED] ${payload.monitorName} latency back to normal`;
  }
}

function getColor(event: AlertEventType): string {
  if (event === 'DOWN') return '#dc2626';
  if (event === 'HIGH_LATENCY') return '#d97706';
  return '#16a34a';
}

function buildHtml(payload: AlertPayload): string {
  const color = getColor(payload.event);
  const rows: Array<[string, string]> = [
    ['Monitor', escapeHtml(payload.monitorName)],
    ['URL', escapeHtml(payload.monitorUrl)],
    ['Event', payload.event],
    ['Timestamp', payload.timestamp.toISOString()],
  ];

  if (payload.statusCode !== undefined && payload.statusCode !== null) {
    rows.push(['HTTP Status', String(payload.statusCode)]);
  }
  if (payload.latencyMs !== undefined && payload.latencyMs !== null) {
    rows.push(['Latency', `${payload.latencyMs} ms`]);
  }
  if (payload.baselineLatencyMs !== undefined && payload.baselineLatencyMs !== null) {
    rows.push(['Baseline Avg', `${payload.baselineLatencyMs} ms`]);
  }
  if (payload.durationSec !== undefined && payload.durationSec !== null) {
    rows.push(['Duration', `${payload.durationSec} s`]);
  }
  if (payload.errorReason) {
    rows.push(['Details', escapeHtml(payload.errorReason)]);
  }

  const tableRows = rows
    .map(
      ([label, val]) =>
        `<tr><td style="padding:6px 12px;color:#64748b;font-weight:600;">${label}</td><td style="padding:6px 12px;color:#0f172a;">${val}</td></tr>`
    )
    .join('');

  return `
    <div style="font-family:Arial,sans-serif;max-width:560px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
      <div style="background:${color};color:#ffffff;padding:12px 16px;font-size:16px;font-weight:700;">
        API Sentinel Alert: ${escapeHtml(payload.event)}
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:14px;">
        ${tableRows}
      </table>
    </div>
  `;
}

export async function sendAlertEmail(payload: AlertPayload): Promise<boolean> {
  try {
    await transporter.sendMail({
      from: env.ALERT_FROM,
      to: env.ALERT_TO,
      subject: getSubject(payload),
      html: buildHtml(payload),
    });
    console.log(`[Alert] Sent ${payload.event} email for "${payload.monitorName}"`);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown SMTP error';
    console.error(`[Alert] Failed to send ${payload.event} email:`, message);
    return false;
  }
}
