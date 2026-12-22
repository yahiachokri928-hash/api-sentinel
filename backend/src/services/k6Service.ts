import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env';
import { ILoadTestMetrics, LoadTestRun } from '../models/LoadTestRun';
import { publishRealtimeEvent } from '../realtime/pubsub';

const MAX_CONCURRENT_RUNS = 2;
const SUMMARY_PREFIX = 'SENTINEL_SUMMARY:';
const K6_SCRIPT_DIR = path.resolve(__dirname, '..', '..', '..', 'k6');
const K6_SCRIPT_FILE = 'load-test.js';

let activeRunCount = 0;

export function canStartLoadTest(): boolean {
  return activeRunCount < MAX_CONCURRENT_RUNS;
}

export function getActiveLoadTestCount(): number {
  return activeRunCount;
}

function toDockerTargetUrl(rawUrl: string): string {
  if (!env.ALLOW_LOCAL_TARGETS) {
    return rawUrl;
  }

  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === '127.0.0.1' || host === 'localhost' || host === '::1') {
    parsed.hostname = 'host.docker.internal';
    return parsed.toString();
  }

  return rawUrl;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function parseK6Summary(stdout: string): ILoadTestMetrics {
  const lines = stdout.split(/\r?\n/);
  const summaryLine = [...lines].reverse().find((line) => line.startsWith(SUMMARY_PREFIX));

  if (!summaryLine) {
    throw new Error('k6 output did not contain a summary payload');
  }

  const raw = JSON.parse(summaryLine.slice(SUMMARY_PREFIX.length)) as Record<string, unknown>;

  return {
    totalRequests: Math.round(toFiniteNumber(raw.totalRequests)),
    rps: toFiniteNumber(raw.rps),
    errorRate: toFiniteNumber(raw.errorRate),
    avgMs: toFiniteNumber(raw.avgMs),
    minMs: toFiniteNumber(raw.minMs),
    maxMs: toFiniteNumber(raw.maxMs),
    p50Ms: toFiniteNumber(raw.p50Ms),
    p95Ms: toFiniteNumber(raw.p95Ms),
    p99Ms: toFiniteNumber(raw.p99Ms),
  };
}

function runK6Docker(
  dockerTargetUrl: string,
  vus: number,
  durationSec: number
): Promise<ILoadTestMetrics> {
  const scriptPath = path.join(K6_SCRIPT_DIR, K6_SCRIPT_FILE);
  if (!fs.existsSync(scriptPath)) {
    return Promise.reject(new Error(`k6 script not found at ${scriptPath}`));
  }

  const args = [
    'run',
    '--rm',
    ...(process.platform === 'linux' ? ['--add-host=host.docker.internal:host-gateway'] : []),
    '-v',
    `${K6_SCRIPT_DIR}:/scripts:ro`,
    '-e',
    `TARGET_URL=${dockerTargetUrl}`,
    '-e',
    `VUS=${vus}`,
    '-e',
    `DURATION_SEC=${durationSec}`,
    'grafana/k6',
    'run',
    '--quiet',
    `/scripts/${K6_SCRIPT_FILE}`,
  ];

  return new Promise<ILoadTestMetrics>((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const child = spawn('docker', args, { windowsHide: true });

    const timeoutMs = (durationSec + 60) * 1000;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error(`k6 run timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`Failed to spawn docker k6: ${err.message}`));
    });

    child.on('close', (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      if (code !== 0) {
        const detail = stderr.trim() || stdout.trim() || `exit code ${code ?? 'null'}`;
        reject(new Error(`k6 exited with code ${code ?? 'null'}: ${detail.slice(-500)}`));
        return;
      }

      try {
        resolve(parseK6Summary(stdout));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to parse k6 summary';
        reject(new Error(msg));
      }
    });
  });
}

export function startK6Run(
  runId: string,
  targetUrl: string,
  vus: number,
  durationSec: number
): void {
  activeRunCount += 1;
  const dockerUrl = toDockerTargetUrl(targetUrl);
  console.log(`[k6] Started run=${runId} target=${dockerUrl} vus=${vus} duration=${durationSec}s`);

  void (async () => {
    try {
      const metrics = await runK6Docker(dockerUrl, vus, durationSec);
      const completedAt = new Date();

      await LoadTestRun.findByIdAndUpdate(runId, {
        $set: {
          status: 'COMPLETED',
          completedAt,
          metrics,
          errorMessage: null,
        },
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
        `[k6] Completed run=${runId} reqs=${metrics.totalRequests} rps=${metrics.rps} p95=${metrics.p95Ms}ms p99=${metrics.p99Ms}ms err=${metrics.errorRate}%`
      );
    } catch (err) {
      const completedAt = new Date();
      const errorMessage = err instanceof Error ? err.message : 'Unknown k6 execution error';

      await LoadTestRun.findByIdAndUpdate(runId, {
        $set: {
          status: 'FAILED',
          completedAt,
          errorMessage,
        },
      }).catch(() => undefined);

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

      console.error(`[k6] Failed run=${runId}:`, errorMessage);
    } finally {
      activeRunCount = Math.max(0, activeRunCount - 1);
    }
  })();
}
