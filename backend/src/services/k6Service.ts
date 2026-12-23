import { performance } from 'perf_hooks';
import { loadTestStore } from '../config/memoryStore';
import { ILoadTestMetrics } from '../models/LoadTestRun';
import { publishRealtimeEvent } from '../realtime/pubsub';

const MAX_CONCURRENT_RUNS = 2;

let activeRunCount = 0;

export function canStartLoadTest(): boolean {
  return activeRunCount < MAX_CONCURRENT_RUNS;
}

export function getActiveLoadTestCount(): number {
  return activeRunCount;
}

function round2(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return round2(sorted[idx]);
}

// In-process HTTP load runner replacing Docker grafana/k6 (Docker daemon is unavailable in this runtime)
async function runInProcessLoadTest(
  targetUrl: string,
  vus: number,
  durationSec: number
): Promise<ILoadTestMetrics> {
  const safeVus = Math.min(Math.max(Math.round(vus), 1), 50);
  const safeDurationMs = Math.min(Math.max(durationSec, 1), 60) * 1000;
  const startWall = performance.now();
  const deadline = startWall + safeDurationMs;

  const latencies: number[] = [];
  let totalRequests = 0;
  let failedRequests = 0;

  const worker = async (): Promise<void> => {
    while (performance.now() < deadline) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      const reqStart = performance.now();

      try {
        const res = await fetch(targetUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'user-agent': 'API-Sentinel-LoadRunner/1.0' },
        });
        await res.body?.cancel().catch(() => undefined);
        latencies.push(performance.now() - reqStart);
        totalRequests += 1;
        if (res.status >= 300) {
          failedRequests += 1;
        }
      } catch {
        latencies.push(performance.now() - reqStart);
        totalRequests += 1;
        failedRequests += 1;
      } finally {
        clearTimeout(timeout);
      }

      if (performance.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  };

  await Promise.all(Array.from({ length: safeVus }, () => worker()));

  const elapsedSec = Math.max(0.001, (performance.now() - startWall) / 1000);
  latencies.sort((a, b) => a - b);

  const sum = latencies.reduce((acc, v) => acc + v, 0);
  const avgMs = latencies.length > 0 ? round2(sum / latencies.length) : 0;
  const minMs = latencies.length > 0 ? round2(latencies[0]) : 0;
  const maxMs = latencies.length > 0 ? round2(latencies[latencies.length - 1]) : 0;

  return {
    totalRequests,
    rps: round2(totalRequests / elapsedSec),
    errorRate: totalRequests > 0 ? round2((failedRequests / totalRequests) * 100) : 0,
    avgMs,
    minMs,
    maxMs,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
  };
}

export function startK6Run(
  runId: string,
  targetUrl: string,
  vus: number,
  durationSec: number
): void {
  activeRunCount += 1;
  console.log(`[LoadTest] Started run=${runId} target=${targetUrl} vus=${vus} duration=${durationSec}s`);

  void (async () => {
    try {
      const metrics = await runInProcessLoadTest(targetUrl, vus, durationSec);
      const completedAt = new Date();

      loadTestStore.update(runId, {
        status: 'COMPLETED',
        completedAt,
        metrics,
        errorMessage: null,
      });

      await publishRealtimeEvent({
        event: 'k6:finished',
        payload: {
          runId,
          targetUrl,
          status: 'COMPLETED',
          metrics,
          errorMessage: null,
          completedAt: completedAt.toISOString(),
        },
      });

      console.log(
        `[LoadTest] Completed run=${runId} reqs=${metrics.totalRequests} rps=${metrics.rps} p95=${metrics.p95Ms}ms p99=${metrics.p99Ms}ms err=${metrics.errorRate}%`
      );
    } catch (err) {
      const completedAt = new Date();
      const errorMessage = err instanceof Error ? err.message : 'Unknown load test error';

      loadTestStore.update(runId, {
        status: 'FAILED',
        completedAt,
        errorMessage,
      });

      await publishRealtimeEvent({
        event: 'k6:finished',
        payload: {
          runId,
          targetUrl,
          status: 'FAILED',
          metrics: null,
          errorMessage,
          completedAt: completedAt.toISOString(),
        },
      });

      console.error(`[LoadTest] Failed run=${runId}:`, errorMessage);
    } finally {
      activeRunCount = Math.max(0, activeRunCount - 1);
    }
  })();
}
