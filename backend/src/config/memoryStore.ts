import crypto from 'crypto';
import type { HttpMethod, IMonitor, MonitorStatus } from '../models/Monitor';
import type { ICheckResult } from '../models/CheckResult';
import type { IIncident, IncidentStatus, IncidentType } from '../models/Incident';
import type { ILoadTestMetrics, ILoadTestRun, LoadTestStatus } from '../models/LoadTestRun';

export function isValidId(id: string): boolean {
  return /^[0-9a-fA-F]{24}$/.test(id);
}

export function generateId(): string {
  return crypto.randomBytes(12).toString('hex');
}

export interface StoredMonitor extends Omit<IMonitor, 'createdAt' | 'updatedAt'> {
  _id: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredCheckResult extends Omit<ICheckResult, 'monitorId' | 'checkedAt'> {
  _id: string;
  monitorId: string;
  checkedAt: string;
}

export interface MonitorRef {
  _id: string;
  name: string;
  url: string;
  status: MonitorStatus;
}

export interface StoredIncident extends Omit<IIncident, 'monitorId' | 'startedAt' | 'resolvedAt' | 'lastAlertSentAt'> {
  _id: string;
  monitorId: string;
  startedAt: string;
  resolvedAt: string | null;
  lastAlertSentAt: string | null;
}

export interface PopulatedIncident extends Omit<StoredIncident, 'monitorId'> {
  monitorId: MonitorRef | string;
}

export interface StoredLoadTestRun extends Omit<ILoadTestRun, 'monitorId' | 'startedAt' | 'completedAt'> {
  _id: string;
  monitorId: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface PopulatedLoadTestRun extends Omit<StoredLoadTestRun, 'monitorId'> {
  monitorId: MonitorRef | string | null;
}

const monitors = new Map<string, StoredMonitor>();
const checks: StoredCheckResult[] = [];
const incidents = new Map<string, StoredIncident>();
const loadTests = new Map<string, StoredLoadTestRun>();

const MAX_CHECKS_PER_MONITOR = 300;
let seeded = false;

export function toMonitorRef(monitorId: string): MonitorRef | string {
  const m = monitors.get(monitorId);
  if (!m) return monitorId;
  return { _id: m._id, name: m.name, url: m.url, status: m.status };
}

export const monitorStore = {
  create(data: {
    name: string;
    url: string;
    method?: HttpMethod;
    headers?: Record<string, string>;
    expectedStatus?: number;
    intervalSec?: number;
    timeoutMs?: number;
    failureThreshold?: number;
    latencyMultiplier?: number;
    isActive?: boolean;
  }): StoredMonitor {
    const now = new Date().toISOString();
    const doc: StoredMonitor = {
      _id: generateId(),
      name: data.name,
      url: data.url,
      method: data.method ?? 'GET',
      headers: data.headers ?? {},
      expectedStatus: data.expectedStatus ?? 200,
      intervalSec: data.intervalSec ?? 30,
      timeoutMs: data.timeoutMs ?? 5000,
      failureThreshold: data.failureThreshold ?? 3,
      latencyMultiplier: data.latencyMultiplier ?? 2.5,
      isActive: data.isActive ?? true,
      status: 'PENDING',
      consecutiveFailures: 0,
      consecutiveLatencySpikes: 0,
      lastCheckedAt: null,
      lastLatencyMs: null,
      lastStatusCode: null,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    };
    monitors.set(doc._id, doc);
    return { ...doc };
  },

  findAll(): StoredMonitor[] {
    return Array.from(monitors.values())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((m) => ({ ...m }));
  },

  findById(id: string): StoredMonitor | null {
    const m = monitors.get(id);
    return m ? { ...m } : null;
  },

  update(id: string, patch: Partial<StoredMonitor>): StoredMonitor | null {
    const existing = monitors.get(id);
    if (!existing) return null;
    const updated: StoredMonitor = {
      ...existing,
      ...patch,
      _id: existing._id,
      updatedAt: new Date().toISOString(),
    };
    monitors.set(id, updated);
    return { ...updated };
  },

  delete(id: string): StoredMonitor | null {
    const existing = monitors.get(id);
    if (!existing) return null;
    monitors.delete(id);
    for (let i = checks.length - 1; i >= 0; i -= 1) {
      if (checks[i].monitorId === id) {
        checks.splice(i, 1);
      }
    }
    for (const [incId, inc] of incidents.entries()) {
      if (inc.monitorId === id) {
        incidents.delete(incId);
      }
    }
    return { ...existing };
  },
};

export const checkResultStore = {
  create(data: {
    monitorId: string;
    statusCode: number | null;
    latencyMs: number;
    isUp: boolean;
    isLatencyAnomaly?: boolean;
    errorReason?: string | null;
    checkedAt?: Date;
  }): StoredCheckResult {
    const doc: StoredCheckResult = {
      _id: generateId(),
      monitorId: data.monitorId,
      statusCode: data.statusCode,
      latencyMs: data.latencyMs,
      isUp: data.isUp,
      isLatencyAnomaly: data.isLatencyAnomaly ?? false,
      errorReason: data.errorReason ?? null,
      checkedAt: (data.checkedAt ?? new Date()).toISOString(),
    };
    checks.push(doc);

    // Keep memory bounded per monitor
    let count = 0;
    for (let i = checks.length - 1; i >= 0; i -= 1) {
      if (checks[i].monitorId === data.monitorId) {
        count += 1;
        if (count > MAX_CHECKS_PER_MONITOR) {
          checks.splice(i, 1);
        }
      }
    }

    return { ...doc };
  },

  findByMonitor(monitorId: string, limit: number): StoredCheckResult[] {
    return checks
      .filter((c) => c.monitorId === monitorId)
      .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))
      .slice(0, limit)
      .map((c) => ({ ...c }));
  },

  findHealthyBaselineSamples(monitorId: string, limit: number): StoredCheckResult[] {
    return checks
      .filter((c) => c.monitorId === monitorId && c.isUp && !c.isLatencyAnomaly)
      .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))
      .slice(0, limit)
      .map((c) => ({ ...c }));
  },
};

export const incidentStore = {
  create(data: {
    monitorId: string;
    type: IncidentType;
    status?: IncidentStatus;
    startedAt?: Date;
    failureCount?: number;
    lastError?: string | null;
    lastLatencyMs?: number | null;
    baselineLatencyMs?: number | null;
    lastAlertSentAt?: Date | null;
  }): StoredIncident {
    const doc: StoredIncident = {
      _id: generateId(),
      monitorId: data.monitorId,
      type: data.type,
      status: data.status ?? 'OPEN',
      startedAt: (data.startedAt ?? new Date()).toISOString(),
      resolvedAt: null,
      durationSec: null,
      failureCount: data.failureCount ?? 1,
      lastError: data.lastError ?? null,
      lastLatencyMs: data.lastLatencyMs ?? null,
      baselineLatencyMs: data.baselineLatencyMs ?? null,
      lastAlertSentAt: data.lastAlertSentAt ? data.lastAlertSentAt.toISOString() : null,
    };
    incidents.set(doc._id, doc);
    return { ...doc };
  },

  findOpen(monitorId: string, type: IncidentType): StoredIncident | null {
    for (const inc of incidents.values()) {
      if (inc.monitorId === monitorId && inc.type === type && inc.status === 'OPEN') {
        return { ...inc };
      }
    }
    return null;
  },

  update(id: string, patch: Partial<StoredIncident>): StoredIncident | null {
    const existing = incidents.get(id);
    if (!existing) return null;
    const updated: StoredIncident = { ...existing, ...patch, _id: existing._id };
    incidents.set(id, updated);
    return { ...updated };
  },

  find(
    filter: { status?: IncidentStatus; type?: IncidentType; monitorId?: string },
    limit: number
  ): PopulatedIncident[] {
    return Array.from(incidents.values())
      .filter((inc) => {
        if (filter.status && inc.status !== filter.status) return false;
        if (filter.type && inc.type !== filter.type) return false;
        if (filter.monitorId && inc.monitorId !== filter.monitorId) return false;
        return true;
      })
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .slice(0, limit)
      .map((inc) => ({
        ...inc,
        monitorId: toMonitorRef(inc.monitorId),
      }));
  },
};

export const loadTestStore = {
  create(data: {
    monitorId: string | null;
    targetUrl: string;
    vus: number;
    durationSec: number;
    status?: LoadTestStatus;
    startedAt?: Date;
  }): StoredLoadTestRun {
    const doc: StoredLoadTestRun = {
      _id: generateId(),
      monitorId: data.monitorId,
      targetUrl: data.targetUrl,
      vus: data.vus,
      durationSec: data.durationSec,
      status: data.status ?? 'RUNNING',
      startedAt: (data.startedAt ?? new Date()).toISOString(),
      completedAt: null,
      metrics: null,
      errorMessage: null,
    };
    loadTests.set(doc._id, doc);
    return { ...doc };
  },

  findById(id: string): StoredLoadTestRun | null {
    const run = loadTests.get(id);
    return run ? { ...run } : null;
  },

  findByIdPopulated(id: string): PopulatedLoadTestRun | null {
    const run = loadTests.get(id);
    if (!run) return null;
    return {
      ...run,
      monitorId: run.monitorId ? toMonitorRef(run.monitorId) : null,
    };
  },

  find(filter: { monitorId?: string }, limit: number): PopulatedLoadTestRun[] {
    return Array.from(loadTests.values())
      .filter((r) => {
        if (filter.monitorId && r.monitorId !== filter.monitorId) return false;
        return true;
      })
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .slice(0, limit)
      .map((r) => ({
        ...r,
        monitorId: r.monitorId ? toMonitorRef(r.monitorId) : null,
      }));
  },

  update(
    id: string,
    patch: {
      status?: LoadTestStatus;
      completedAt?: Date | null;
      metrics?: ILoadTestMetrics | null;
      errorMessage?: string | null;
    }
  ): StoredLoadTestRun | null {
    const existing = loadTests.get(id);
    if (!existing) return null;
    const updated: StoredLoadTestRun = {
      ...existing,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.completedAt !== undefined
        ? { completedAt: patch.completedAt ? patch.completedAt.toISOString() : null }
        : {}),
      ...(patch.metrics !== undefined ? { metrics: patch.metrics } : {}),
      ...(patch.errorMessage !== undefined ? { errorMessage: patch.errorMessage } : {}),
    };
    loadTests.set(id, updated);
    return { ...updated };
  },

  delete(id: string): boolean {
    return loadTests.delete(id);
  },
};

export function seedDemoData(port: number): void {
  if (seeded || monitors.size > 0) return;
  seeded = true;

  const baseUrl = `http://127.0.0.1:${port}/demo`;
  const healthy = monitorStore.create({
    name: 'Demo Healthy API',
    url: `${baseUrl}/healthy`,
    method: 'GET',
    expectedStatus: 200,
    intervalSec: 15,
    timeoutMs: 5000,
    failureThreshold: 2,
    latencyMultiplier: 2.5,
    isActive: true,
  });

  const slow = monitorStore.create({
    name: 'Demo Slow API',
    url: `${baseUrl}/slow?delay=220`,
    method: 'GET',
    expectedStatus: 200,
    intervalSec: 20,
    timeoutMs: 5000,
    failureThreshold: 2,
    latencyMultiplier: 2.5,
    isActive: true,
  });

  const flaky = monitorStore.create({
    name: 'Demo Flaky API',
    url: `${baseUrl}/flaky`,
    method: 'GET',
    expectedStatus: 200,
    intervalSec: 20,
    timeoutMs: 5000,
    failureThreshold: 2,
    latencyMultiplier: 2.5,
    isActive: true,
  });

  // Seed a few baseline checks so charts have initial points immediately
  const now = Date.now();
  for (let i = 7; i >= 1; i -= 1) {
    const ts = new Date(now - i * 15000);
    checkResultStore.create({
      monitorId: healthy._id,
      statusCode: 200,
      latencyMs: Math.round((2 + Math.random() * 2.5) * 100) / 100,
      isUp: true,
      isLatencyAnomaly: false,
      checkedAt: ts,
    });
    checkResultStore.create({
      monitorId: slow._id,
      statusCode: 200,
      latencyMs: Math.round((215 + Math.random() * 25) * 100) / 100,
      isUp: true,
      isLatencyAnomaly: i === 2,
      checkedAt: ts,
    });
    checkResultStore.create({
      monitorId: flaky._id,
      statusCode: 200,
      latencyMs: Math.round((3 + Math.random() * 4) * 100) / 100,
      isUp: true,
      isLatencyAnomaly: false,
      checkedAt: ts,
    });
  }

  monitorStore.update(healthy._id, {
    status: 'UP',
    lastCheckedAt: new Date(now - 15000).toISOString(),
    lastLatencyMs: 2.4,
    lastStatusCode: 200,
  });
  monitorStore.update(slow._id, {
    status: 'UP',
    lastCheckedAt: new Date(now - 15000).toISOString(),
    lastLatencyMs: 224.8,
    lastStatusCode: 200,
  });
  monitorStore.update(flaky._id, {
    status: 'UP',
    lastCheckedAt: new Date(now - 15000).toISOString(),
    lastLatencyMs: 3.7,
    lastStatusCode: 200,
  });

  console.log('[Store] Seeded 3 demo monitors targeting local /demo endpoints');
}
