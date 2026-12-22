import { performance } from 'perf_hooks';
import {
  checkResultStore,
  incidentStore,
  monitorStore,
} from '../config/memoryStore';
import type { MonitorStatus } from '../models/Monitor';
import { unscheduleMonitor } from '../queues/monitorQueue';
import { assertSafeTargetUrl, UnsafeUrlError } from '../utils/ssrfGuard';
import { sendAlertEmail } from '../services/alertService';
import { publishRealtimeEvent } from '../realtime/pubsub';

const BASELINE_WINDOW = 20;
const MIN_BASELINE_SAMPLES = 5;
const MIN_ANOMALY_LATENCY_MS = 100;
const MIN_ANOMALY_DELTA_MS = 50;

export interface CheckExecutionSummary {
  skipped?: boolean;
  monitorId: string;
  isUp?: boolean;
  isLatencyAnomaly?: boolean;
  statusCode?: number | null;
  latencyMs?: number;
  errorReason?: string | null;
  incidentEvent?: string | null;
}

function buildHeaders(rawHeaders: unknown): Record<string, string> {
  const headers: Record<string, string> = {
    'user-agent': 'API-Sentinel/1.0',
  };

  if (rawHeaders instanceof Map) {
    for (const [k, v] of rawHeaders.entries()) {
      headers[String(k)] = String(v);
    }
  } else if (rawHeaders && typeof rawHeaders === 'object') {
    for (const [k, v] of Object.entries(rawHeaders)) {
      if (typeof v === 'string') {
        headers[k] = v;
      }
    }
  }

  return headers;
}

function calcDurationSec(startedAtIso: string, resolvedAt: Date): number {
  return Math.max(0, Math.round((resolvedAt.getTime() - new Date(startedAtIso).getTime()) / 1000));
}

function computeBaselineLatencyMs(monitorId: string): number | null {
  const samples = checkResultStore.findHealthyBaselineSamples(monitorId, BASELINE_WINDOW);

  if (samples.length < MIN_BASELINE_SAMPLES) {
    return null;
  }

  const sum = samples.reduce((acc, s) => acc + s.latencyMs, 0);
  return Math.round((sum / samples.length) * 100) / 100;
}

export async function executeMonitorCheck(
  monitorId: string
): Promise<CheckExecutionSummary> {
  const monitor = monitorStore.findById(monitorId);

  if (!monitor) {
    await unscheduleMonitor(monitorId);
    return { skipped: true, monitorId };
  }

  if (!monitor.isActive) {
    return { skipped: true, monitorId };
  }

  let statusCode: number | null = null;
  let isUp = false;
  let errorReason: string | null = null;
  let latencyMs = 0;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), monitor.timeoutMs);
  const startedAt = performance.now();

  try {
    await assertSafeTargetUrl(monitor.url);

    const response = await fetch(monitor.url, {
      method: monitor.method,
      headers: buildHeaders(monitor.headers),
      redirect: 'manual',
      signal: controller.signal,
    });

    latencyMs = Math.round((performance.now() - startedAt) * 100) / 100;
    statusCode = response.status;

    await response.body?.cancel().catch(() => undefined);

    if (response.status === monitor.expectedStatus) {
      isUp = true;
    } else {
      errorReason = `Expected HTTP ${monitor.expectedStatus}, got ${response.status}`;
    }
  } catch (err) {
    latencyMs = Math.round((performance.now() - startedAt) * 100) / 100;

    if (err instanceof UnsafeUrlError) {
      errorReason = err.message;
    } else if (err instanceof Error && err.name === 'AbortError') {
      errorReason = `Timeout after ${monitor.timeoutMs}ms`;
    } else if (err instanceof Error) {
      errorReason = err.message;
    } else {
      errorReason = 'Unknown network error';
    }
  } finally {
    clearTimeout(timer);
  }

  const checkedAt = new Date();
  let isLatencyAnomaly = false;
  let baselineLatencyMs: number | null = null;
  let nextFailures = monitor.consecutiveFailures;
  let nextLatencySpikes = monitor.consecutiveLatencySpikes;
  let nextStatus: MonitorStatus = monitor.status;
  let incidentEvent: string | null = null;

  if (!isUp) {
    nextFailures = monitor.consecutiveFailures + 1;
    nextLatencySpikes = 0;

    if (nextFailures >= monitor.failureThreshold) {
      nextStatus = 'DOWN';

      const openDown = incidentStore.findOpen(monitor._id, 'DOWN');

      if (!openDown) {
        const created = incidentStore.create({
          monitorId: monitor._id,
          type: 'DOWN',
          status: 'OPEN',
          startedAt: checkedAt,
          failureCount: nextFailures,
          lastError: errorReason,
          lastLatencyMs: latencyMs,
          lastAlertSentAt: checkedAt,
        });

        incidentEvent = 'OPENED_DOWN';
        await sendAlertEmail({
          event: 'DOWN',
          monitorName: monitor.name,
          monitorUrl: monitor.url,
          statusCode,
          latencyMs,
          errorReason,
          timestamp: checkedAt,
        });

        await publishRealtimeEvent({
          event: 'incident:updated',
          payload: {
            action: 'OPENED',
            type: 'DOWN',
            monitorId: monitor._id,
            monitorName: monitor.name,
            incidentId: created._id,
            durationSec: null,
            lastError: errorReason,
            lastLatencyMs: latencyMs,
            baselineLatencyMs: null,
            timestamp: checkedAt.toISOString(),
          },
        });
      } else {
        incidentStore.update(openDown._id, {
          failureCount: nextFailures,
          lastError: errorReason,
          lastLatencyMs: latencyMs,
        });
      }
    }
  } else {
    nextFailures = 0;

    const openDown = incidentStore.findOpen(monitor._id, 'DOWN');

    if (openDown) {
      const durationSec = calcDurationSec(openDown.startedAt, checkedAt);
      incidentStore.update(openDown._id, {
        status: 'RESOLVED',
        resolvedAt: checkedAt.toISOString(),
        durationSec,
        lastAlertSentAt: checkedAt.toISOString(),
      });

      incidentEvent = 'RESOLVED_DOWN';
      await sendAlertEmail({
        event: 'RECOVERED_DOWN',
        monitorName: monitor.name,
        monitorUrl: monitor.url,
        statusCode,
        latencyMs,
        durationSec,
        timestamp: checkedAt,
      });

      await publishRealtimeEvent({
        event: 'incident:updated',
        payload: {
          action: 'RESOLVED',
          type: 'DOWN',
          monitorId: monitor._id,
          monitorName: monitor.name,
          incidentId: openDown._id,
          durationSec,
          lastError: openDown.lastError,
          lastLatencyMs: latencyMs,
          baselineLatencyMs: null,
          timestamp: checkedAt.toISOString(),
        },
      });
    }

    baselineLatencyMs = computeBaselineLatencyMs(monitor._id);
    if (baselineLatencyMs !== null) {
      const thresholdMs = Math.max(
        baselineLatencyMs * monitor.latencyMultiplier,
        MIN_ANOMALY_LATENCY_MS
      );
      if (latencyMs >= thresholdMs && latencyMs - baselineLatencyMs >= MIN_ANOMALY_DELTA_MS) {
        isLatencyAnomaly = true;
      }
    }

    const openLatency = incidentStore.findOpen(monitor._id, 'HIGH_LATENCY');

    if (isLatencyAnomaly) {
      nextLatencySpikes = monitor.consecutiveLatencySpikes + 1;

      if (nextLatencySpikes >= monitor.failureThreshold) {
        nextStatus = 'DEGRADED';

        if (!openLatency) {
          const message = `Latency ${latencyMs}ms exceeded baseline ${baselineLatencyMs}ms`;
          const created = incidentStore.create({
            monitorId: monitor._id,
            type: 'HIGH_LATENCY',
            status: 'OPEN',
            startedAt: checkedAt,
            failureCount: nextLatencySpikes,
            lastLatencyMs: latencyMs,
            baselineLatencyMs,
            lastError: message,
            lastAlertSentAt: checkedAt,
          });

          incidentEvent = 'OPENED_HIGH_LATENCY';
          await sendAlertEmail({
            event: 'HIGH_LATENCY',
            monitorName: monitor.name,
            monitorUrl: monitor.url,
            statusCode,
            latencyMs,
            baselineLatencyMs,
            timestamp: checkedAt,
          });

          await publishRealtimeEvent({
            event: 'incident:updated',
            payload: {
              action: 'OPENED',
              type: 'HIGH_LATENCY',
              monitorId: monitor._id,
              monitorName: monitor.name,
              incidentId: created._id,
              durationSec: null,
              lastError: message,
              lastLatencyMs: latencyMs,
              baselineLatencyMs,
              timestamp: checkedAt.toISOString(),
            },
          });
        } else {
          incidentStore.update(openLatency._id, {
            failureCount: nextLatencySpikes,
            lastLatencyMs: latencyMs,
            baselineLatencyMs,
            lastError: `Latency ${latencyMs}ms exceeded baseline ${baselineLatencyMs}ms`,
          });
        }
      } else {
        nextStatus = openLatency ? 'DEGRADED' : 'UP';
      }
    } else {
      nextLatencySpikes = 0;
      nextStatus = 'UP';

      if (openLatency) {
        const durationSec = calcDurationSec(openLatency.startedAt, checkedAt);
        incidentStore.update(openLatency._id, {
          status: 'RESOLVED',
          resolvedAt: checkedAt.toISOString(),
          durationSec,
          lastLatencyMs: latencyMs,
          lastAlertSentAt: checkedAt.toISOString(),
        });

        incidentEvent = 'RESOLVED_HIGH_LATENCY';
        await sendAlertEmail({
          event: 'RECOVERED_LATENCY',
          monitorName: monitor.name,
          monitorUrl: monitor.url,
          statusCode,
          latencyMs,
          baselineLatencyMs,
          durationSec,
          timestamp: checkedAt,
        });

        await publishRealtimeEvent({
          event: 'incident:updated',
          payload: {
            action: 'RESOLVED',
            type: 'HIGH_LATENCY',
            monitorId: monitor._id,
            monitorName: monitor.name,
            incidentId: openLatency._id,
            durationSec,
            lastError: openLatency.lastError,
            lastLatencyMs: latencyMs,
            baselineLatencyMs,
            timestamp: checkedAt.toISOString(),
          },
        });
      }
    }
  }

  checkResultStore.create({
    monitorId: monitor._id,
    statusCode,
    latencyMs,
    isUp,
    isLatencyAnomaly,
    errorReason,
    checkedAt,
  });

  monitorStore.update(monitor._id, {
    status: nextStatus,
    consecutiveFailures: nextFailures,
    consecutiveLatencySpikes: nextLatencySpikes,
    lastCheckedAt: checkedAt.toISOString(),
    lastLatencyMs: latencyMs,
    lastStatusCode: statusCode,
    lastError: errorReason,
  });

  await publishRealtimeEvent({
    event: 'check:completed',
    payload: {
      monitorId: monitor._id,
      monitorName: monitor.name,
      status: nextStatus,
      isUp,
      isLatencyAnomaly,
      statusCode,
      latencyMs,
      errorReason,
      checkedAt: checkedAt.toISOString(),
    },
  });

  return {
    monitorId,
    isUp,
    isLatencyAnomaly,
    statusCode,
    latencyMs,
    errorReason,
    incidentEvent,
  };
}
