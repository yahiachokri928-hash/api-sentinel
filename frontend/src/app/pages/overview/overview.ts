import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { ApiService } from '../../services/api.service';
import { RealtimeService } from '../../services/realtime.service';
import { HttpMethod, Monitor } from '../../models/api.models';

function extractError(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    const payload = err.error as
      | { error?: string; details?: Array<{ message?: string }> }
      | null;
    if (payload?.details && payload.details.length > 0 && payload.details[0].message) {
      return payload.details[0].message;
    }
    if (payload?.error) {
      return payload.error;
    }
  }
  return fallback;
}

@Component({
  selector: 'app-overview',
  imports: [FormsModule, DatePipe, DecimalPipe, RouterLink],
  templateUrl: './overview.html',
})
export class OverviewComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  readonly monitors = signal<Monitor[]>([]);
  readonly openIncidents = signal(0);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly formOpen = signal(false);
  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);
  readonly busyId = signal<string | null>(null);

  formName = '';
  formUrl = 'http://127.0.0.1:4000/healthy';
  formMethod: HttpMethod = 'GET';
  formExpectedStatus = 200;
  formIntervalSec = 15;
  formTimeoutMs = 5000;
  formFailureThreshold = 2;
  formLatencyMultiplier = 2.5;

  readonly totalCount = computed(() => this.monitors().length);

  readonly activeCount = computed(
    () => this.monitors().filter((m) => m.isActive).length
  );

  readonly upCount = computed(
    () => this.monitors().filter((m) => m.isActive && m.status === 'UP').length
  );

  readonly healthRate = computed(() => {
    const active = this.monitors().filter((m) => m.isActive && m.status !== 'PENDING');
    if (active.length === 0) return null;
    const healthy = active.filter((m) => m.status === 'UP').length;
    return (healthy / active.length) * 100;
  });

  readonly avgLatency = computed(() => {
    const vals = this.monitors()
      .map((m) => m.lastLatencyMs)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    if (vals.length === 0) return null;
    return vals.reduce((acc, v) => acc + v, 0) / vals.length;
  });

  ngOnInit(): void {
    this.loadData();

    this.realtime.checkCompleted$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt) => {
        this.monitors.update((list) =>
          list.map((m) =>
            m._id === evt.monitorId
              ? {
                  ...m,
                  status: evt.status,
                  lastCheckedAt: evt.checkedAt,
                  lastLatencyMs: evt.latencyMs,
                  lastStatusCode: evt.statusCode,
                  lastError: evt.errorReason,
                  consecutiveFailures: evt.isUp ? 0 : m.consecutiveFailures + 1,
                }
              : m
          )
        );
      });

    this.realtime.incidentUpdated$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.refreshOpenIncidents();
      });
  }

  loadData(): void {
    this.loading.set(true);
    this.error.set(null);

    forkJoin({
      monitors: this.api.getMonitors(),
      incidents: this.api.getIncidents({ status: 'OPEN', limit: 200 }),
    }).subscribe({
      next: ({ monitors, incidents }) => {
        this.monitors.set(monitors);
        this.openIncidents.set(incidents.length);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(extractError(err, 'Failed to load dashboard data from backend.'));
        this.loading.set(false);
      },
    });
  }

  refreshOpenIncidents(): void {
    this.api.getIncidents({ status: 'OPEN', limit: 200 }).subscribe({
      next: (list) => this.openIncidents.set(list.length),
    });
  }

  applyPreset(kind: 'healthy' | 'flaky' | 'slow'): void {
    if (kind === 'healthy') {
      this.formName = 'Demo Healthy API';
      this.formUrl = 'http://127.0.0.1:4000/healthy';
      this.formIntervalSec = 15;
    } else if (kind === 'flaky') {
      this.formName = 'Demo Flaky API';
      this.formUrl = 'http://127.0.0.1:4000/flaky';
      this.formIntervalSec = 15;
    } else {
      this.formName = 'Demo Slow API';
      this.formUrl = 'http://127.0.0.1:4000/slow';
      this.formIntervalSec = 15;
    }
  }

  createMonitor(): void {
    this.formError.set(null);
    const trimmedName = this.formName.trim();
    const trimmedUrl = this.formUrl.trim();

    if (trimmedName.length < 2) {
      this.formError.set('Name must be at least 2 characters.');
      return;
    }

    this.submitting.set(true);
    this.api
      .createMonitor({
        name: trimmedName,
        url: trimmedUrl,
        method: this.formMethod,
        expectedStatus: Number(this.formExpectedStatus),
        intervalSec: Number(this.formIntervalSec),
        timeoutMs: Number(this.formTimeoutMs),
        failureThreshold: Number(this.formFailureThreshold),
        latencyMultiplier: Number(this.formLatencyMultiplier),
        isActive: true,
      })
      .subscribe({
        next: (created) => {
          this.monitors.update((list) => [created, ...list]);
          this.formName = '';
          this.formOpen.set(false);
          this.submitting.set(false);
          this.realtime.showToast('success', 'Monitor Created', `Scheduled ${created.name}`);
        },
        error: (err) => {
          this.formError.set(extractError(err, 'Failed to create monitor.'));
          this.submitting.set(false);
        },
      });
  }

  runCheckNow(monitor: Monitor): void {
    this.busyId.set(monitor._id);
    this.api.triggerCheck(monitor._id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.realtime.showToast('info', 'Check Queued', `Manual check sent for ${monitor.name}`);
      },
      error: (err) => {
        this.busyId.set(null);
        this.realtime.showToast('danger', 'Check Failed', extractError(err, 'Could not queue check'));
      },
    });
  }

  toggleMonitor(monitor: Monitor): void {
    this.busyId.set(monitor._id);
    this.api.toggleMonitor(monitor._id).subscribe({
      next: (updated) => {
        this.monitors.update((list) =>
          list.map((m) => (m._id === updated._id ? updated : m))
        );
        this.busyId.set(null);
      },
      error: (err) => {
        this.busyId.set(null);
        this.realtime.showToast('danger', 'Toggle Failed', extractError(err, 'Could not toggle monitor'));
      },
    });
  }

  deleteMonitor(monitor: Monitor): void {
    this.busyId.set(monitor._id);
    this.api.deleteMonitor(monitor._id).subscribe({
      next: () => {
        this.monitors.update((list) => list.filter((m) => m._id !== monitor._id));
        this.refreshOpenIncidents();
        this.busyId.set(null);
      },
      error: (err) => {
        this.busyId.set(null);
        this.realtime.showToast('danger', 'Delete Failed', extractError(err, 'Could not delete monitor'));
      },
    });
  }

  badgeClass(monitor: Monitor): string {
    if (!monitor.isActive) return 'badge badge-paused';
    switch (monitor.status) {
      case 'UP':
        return 'badge badge-up';
      case 'DEGRADED':
        return 'badge badge-degraded';
      case 'DOWN':
        return 'badge badge-down';
      default:
        return 'badge badge-pending';
    }
  }

  badgeLabel(monitor: Monitor): string {
    return monitor.isActive ? monitor.status : 'PAUSED';
  }
}
