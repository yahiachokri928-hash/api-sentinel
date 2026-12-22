import { monitorStore } from '../config/memoryStore';

export const MONITOR_QUEUE_NAME = 'api-monitor-checks';

export interface MonitorJobData {
  monitorId: string;
  trigger?: 'scheduled' | 'manual';
}

type MonitorCheckHandler = (monitorId: string) => Promise<unknown>;

const timers = new Map<string, ReturnType<typeof setInterval>>();
let checkHandler: MonitorCheckHandler | null = null;

export function registerMonitorCheckHandler(handler: MonitorCheckHandler): void {
  checkHandler = handler;
}

export async function scheduleMonitor(
  monitorId: string,
  intervalSec: number
): Promise<void> {
  await unscheduleMonitor(monitorId);
  const safeIntervalMs = Math.max(intervalSec, 5) * 1000;

  const timer = setInterval(() => {
    if (!checkHandler) return;
    void checkHandler(monitorId).catch((err) => {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      console.error(`[Queue] Scheduled check failed for ${monitorId}:`, msg);
    });
  }, safeIntervalMs);

  timer.unref?.();
  timers.set(monitorId, timer);
}

export async function unscheduleMonitor(monitorId: string): Promise<void> {
  const existing = timers.get(monitorId);
  if (existing) {
    clearInterval(existing);
    timers.delete(monitorId);
  }
}

export async function triggerImmediateCheck(monitorId: string): Promise<void> {
  if (!checkHandler) return;
  setImmediate(() => {
    void checkHandler?.(monitorId).catch((err) => {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      console.error(`[Queue] Manual check failed for ${monitorId}:`, msg);
    });
  });
}

export async function syncMonitorSchedulers(): Promise<void> {
  const monitors = monitorStore.findAll();
  const activeIds = new Set<string>();

  for (const monitor of monitors) {
    if (monitor.isActive) {
      activeIds.add(monitor._id);
      await scheduleMonitor(monitor._id, monitor.intervalSec);
    }
  }

  for (const id of Array.from(timers.keys())) {
    if (!activeIds.has(id)) {
      await unscheduleMonitor(id);
    }
  }

  console.log(`[Queue] Synced ${activeIds.size} active in-process monitor scheduler(s)`);
}

export async function closeMonitorQueue(): Promise<void> {
  for (const timer of timers.values()) {
    clearInterval(timer);
  }
  timers.clear();
  console.log('[Queue] Closed');
}
