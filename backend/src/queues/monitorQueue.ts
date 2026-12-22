import { Queue } from 'bullmq';
import { getBullConnectionOptions } from '../config/redis';
import { Monitor } from '../models/Monitor';

export const MONITOR_QUEUE_NAME = 'api-monitor-checks';

export interface MonitorJobData {
  monitorId: string;
  trigger?: 'scheduled' | 'manual';
}

export const monitorQueue = new Queue<MonitorJobData>(MONITOR_QUEUE_NAME, {
  connection: getBullConnectionOptions(),
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: { count: 200 },
    removeOnFail: { count: 200 },
  },
});

function getSchedulerId(monitorId: string): string {
  return `monitor-${monitorId}`;
}

export async function scheduleMonitor(
  monitorId: string,
  intervalSec: number
): Promise<void> {
  await monitorQueue.upsertJobScheduler(
    getSchedulerId(monitorId),
    { every: intervalSec * 1000 },
    {
      name: 'check-monitor',
      data: { monitorId, trigger: 'scheduled' },
    }
  );
}

export async function unscheduleMonitor(monitorId: string): Promise<void> {
  await monitorQueue.removeJobScheduler(getSchedulerId(monitorId));
}

export async function triggerImmediateCheck(monitorId: string): Promise<void> {
  await monitorQueue.add(
    'check-monitor',
    { monitorId, trigger: 'manual' },
    { jobId: `manual-${monitorId}-${Date.now()}` }
  );
}

// Reconcile Redis schedulers with MongoDB (source of truth) on startup
export async function syncMonitorSchedulers(): Promise<void> {
  const monitors = await Monitor.find({}, { _id: 1, intervalSec: 1, isActive: 1 }).lean();
  const activeIds = new Set<string>();

  for (const monitor of monitors) {
    const id = monitor._id.toString();
    if (monitor.isActive) {
      activeIds.add(getSchedulerId(id));
      await scheduleMonitor(id, monitor.intervalSec);
    }
  }

  const existingSchedulers = await monitorQueue.getJobSchedulers();
  for (const scheduler of existingSchedulers) {
    if (scheduler.key.startsWith('monitor-') && !activeIds.has(scheduler.key)) {
      await monitorQueue.removeJobScheduler(scheduler.key);
    }
  }

  console.log(`[Queue] Synced ${activeIds.size} active monitor scheduler(s)`);
}

export async function closeMonitorQueue(): Promise<void> {
  await monitorQueue.close();
  console.log('[Queue] Closed');
}
