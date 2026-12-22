import http from 'k6/http';
import { sleep } from 'k6';

const targetUrl = __ENV.TARGET_URL;
const vus = Number(__ENV.VUS || 10);
const durationSec = Number(__ENV.DURATION_SEC || 10);

if (!targetUrl) {
  throw new Error('TARGET_URL environment variable is required');
}

export const options = {
  vus,
  duration: `${durationSec}s`,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(50)', 'p(90)', 'p(95)', 'p(99)'],
};

export default function () {
  http.get(targetUrl, { timeout: '10s' });
  sleep(0.1);
}

function round2(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function handleSummary(data) {
  const reqs = data.metrics.http_reqs ? data.metrics.http_reqs.values : {};
  const failed = data.metrics.http_req_failed ? data.metrics.http_req_failed.values : {};
  const dur = data.metrics.http_req_duration ? data.metrics.http_req_duration.values : {};

  const summary = {
    totalRequests: Math.round(Number(reqs.count || 0)),
    rps: round2(reqs.rate || 0),
    errorRate: round2(Number(failed.rate || 0) * 100),
    avgMs: round2(dur.avg || 0),
    minMs: round2(dur.min || 0),
    maxMs: round2(dur.max || 0),
    p50Ms: round2(dur['p(50)'] !== undefined ? dur['p(50)'] : (dur.med || 0)),
    p95Ms: round2(dur['p(95)'] || 0),
    p99Ms: round2(dur['p(99)'] || 0),
  };

  return {
    stdout: `SENTINEL_SUMMARY:${JSON.stringify(summary)}\n`,
  };
}
