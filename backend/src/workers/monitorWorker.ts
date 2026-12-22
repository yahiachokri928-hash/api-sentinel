import { performance } from 'perf_hooks';
import { Job, Worker } from 'bullmq';
import { getBullConnectionOptions } from '../config/redis';
import { Monitor } from '../models/Monitor';
import { CheckResult } from '../models/CheckResult';
import {
  MONITOR_QUEUE_NAME,
  MonitorJobData,
  unscheduleMonitor,
} from '../queues/monitorQueue';
import { assertSafeTargetUrl, UnsafeUrlError } from '../utils/ssrfGuard';

export interface CheckExecutionSummary {
  skipped?: boolean;
  monitorId: string;
  isUp?: boolean;
  statusCode?: number | null;
  latencyMs?: number;
  errorReason?: string | null;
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

export async function executeMonitorCheck(
  monitorId: string
): Promise<CheckExecutionSummary> {
  const monitor = await Monitor.findById(monitorId).lean();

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
    // Re-validate before every request to protect against DNS rebinding / policy changes
    await assertSafeTargetUrl(monitor.url);

    const response = await fetch(monitor.url, {
      method: monitor.method,
      headers: buildHeaders(monitor.headers),
      redirect: 'manual',
      signal: controller.signal,
    });

    latencyMs = Math.round((performance.now() - startedAt) * 100) / 100;
    statusCode = response.status;

    // Drain/cancel body to avoid leaking sockets in Node fetch pool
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
  const nextFailures = isUp ? 0 : monitor.consecutiveFailures + 1;

  let nextStatus = monitor.status;
  if (isUp) {
    nextStatus = 'UP';
  } else if (nextFailures >= monitor.failureThreshold) {
    nextStatus = 'DOWN';
  }

  await CheckResult.create({
    monitorId: monitor._id,
    statusCode,
    latencyMs,
    isUp,
    isLatencyAnomaly: false,
    errorReason,
    checkedAt,
  });

  await Monitor.findByIdAndUpdate(monitor._id, {
    $set: {
      status: nextStatus,
      consecutiveFailures: nextFailures,
      lastCheckedAt: checkedAt,
      lastLatencyMs: latencyMs,
      lastStatusCode: statusCode,
      lastError: errorReason,
    },
  });

  return {
    monitorId,
    isUp,
    statusCode,
    latencyMs,
    errorReason,
  };
}

export function createMonitorWorker(): Worker<MonitorJobData, CheckExecutionSummary> {
  const worker = new Worker<MonitorJobData, CheckExecutionSummary>(
    MONITOR_QUEUE_NAME,
    async (job: Job<MonitorJobData>) => {
      return executeMonitorCheck(job.data.monitorId);
    },
    {
      connection: getBullConnectionOptions(),
      concurrency: 10,
    }
  );

  worker.on('completed', (job, result) => {
    if (result.skipped) {
      return;
    }
    const label = result.isUp ? 'UP' : 'FAIL';
    console.log(
      `[Worker] ${label} monitor=${result.monitorId} status=${result.statusCode ?? 'ERR'} latency=${result.latencyMs}ms trigger=${job.data.trigger ?? 'scheduled'}`
    );
  });

  worker.on('failed', (job, err) => {
    console.error(`[Worker] Job ${job?.id ?? 'unknown'} failed:`, err.message);
  });

  return worker;
}
