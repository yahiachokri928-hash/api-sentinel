import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, finalize, forkJoin, of } from 'rxjs';
import {
  CheckCircle2,
  LucideAngularModule,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-angular';
import { ApiService } from '../../services/api.service';
import { RealtimeService } from '../../services/realtime.service';
import { CheckResult, HttpMethod, Monitor } from '../../models/api.models';

export type MonitorFilterMode = 'ALL' | 'ACTIVE' | 'PAUSED';

export interface UptimeTick {
  key: string;
  state: 'empty' | 'up' | 'slow' | 'down';
  title: string;
}

const TICK_COUNT = 20;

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

function extractFieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof HttpErrorResponse)) {
    return {};
  }

  const payload = err.error as
    | {
        details?: Array<{
          path?: string | Array<string | number>;
          message?: string;
        }>;
      }
    | null;

  return (payload?.details ?? []).reduce<Record<string, string>>((errors, detail) => {
    const field =
      typeof detail.path === 'string'
        ? detail.path
        : detail.path?.[0];
    if (typeof field === 'string' && detail.message) {
      errors[field] = detail.message;
    }
    return errors;
  }, {});
}

function buildTicks(checksDesc: CheckResult[]): UptimeTick[] {
  const recent = checksDesc.slice(0, TICK_COUNT).reverse();
  const emptyCount = Math.max(0, TICK_COUNT - recent.length);
  const ticks: UptimeTick[] = [];

  for (let i = 0; i < emptyCount; i += 1) {
    ticks.push({ key: `empty-${i}`, state: 'empty', title: 'No data' });
  }

  for (const c of recent) {
    const time = new Date(c.checkedAt).toLocaleTimeString('en-GB', { hour12: false });
    const state: UptimeTick['state'] = !c.isUp
      ? 'down'
      : c.isLatencyAnomaly
        ? 'slow'
        : 'up';
    const label = state === 'down' ? 'FAIL' : state === 'slow' ? 'SLOW' : 'UP';
    const http = c.statusCode !== null ? `HTTP ${c.statusCode}` : 'ERR';
    ticks.push({
      key: c._id,
      state,
      title: `${time} · ${label} · ${http} · ${c.latencyMs.toFixed(1)} ms`,
    });
  }

  return ticks;
}

@Component({
  selector: 'app-overview',
  imports: [FormsModule, DatePipe, DecimalPipe, RouterLink, LucideAngularModule],
  templateUrl: './overview.html',
})
export class OverviewComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  private previouslyFocused: HTMLElement | null = null;

  @ViewChild('monitorDrawer') private monitorDrawer?: ElementRef<HTMLElement>;
  @ViewChild('drawerCloseButton')
  private drawerCloseButton?: ElementRef<HTMLButtonElement>;

  readonly refreshIcon = RefreshCw;
  readonly plusIcon = Plus;
  readonly searchIcon = Search;
  readonly closeIcon = X;
  readonly checkIcon = CheckCircle2;
  readonly pauseIcon = Pause;
  readonly playIcon = Play;
  readonly trashIcon = Trash2;

  readonly monitors = signal<Monitor[]>([]);
  readonly checksByMonitor = signal<Record<string, CheckResult[]>>({});
  readonly openIncidents = signal(0);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly formOpen = signal(false);
  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);
  readonly formFieldErrors = signal<Record<string, string>>({});
  readonly busyId = signal<string | null>(null);

  readonly searchQuery = signal('');
  readonly statusFilter = signal<MonitorFilterMode>('ALL');

  formName = '';
  formUrl = 'http://127.0.0.1:5000/demo/healthy';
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

  readonly pausedCount = computed(
    () => this.monitors().filter((m) => !m.isActive).length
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

  readonly filteredMonitors = computed(() => {
    const mode = this.statusFilter();
    const q = this.searchQuery().trim().toLowerCase();

    return this.monitors().filter((m) => {
      if (mode === 'ACTIVE' && !m.isActive) return false;
      if (mode === 'PAUSED' && m.isActive) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.url.toLowerCase().includes(q) ||
        m.method.toLowerCase().includes(q)
      );
    });
  });

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.formOpen()) {
      this.closeDrawer();
    }
  }

  onDrawerKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Tab') {
      return;
    }

    const drawer = this.monitorDrawer?.nativeElement;
    if (!drawer) {
      return;
    }

    const focusable = Array.from(
      drawer.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((element) => element.offsetParent !== null);

    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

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

        const nextCheck: CheckResult = {
          _id: `live-${Date.now()}-${Math.random()}`,
          monitorId: evt.monitorId,
          statusCode: evt.statusCode,
          latencyMs: evt.latencyMs,
          isUp: evt.isUp,
          isLatencyAnomaly: evt.isLatencyAnomaly,
          errorReason: evt.errorReason,
          checkedAt: evt.checkedAt,
        };

        this.checksByMonitor.update((map) => {
          const prev = map[evt.monitorId] ?? [];
          return {
            ...map,
            [evt.monitorId]: [nextCheck, ...prev].slice(0, TICK_COUNT),
          };
        });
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
        this.loadRecentChecks(monitors);
      },
      error: (err) => {
        this.error.set(extractError(err, 'Failed to load dashboard data from backend.'));
        this.loading.set(false);
      },
    });
  }

  private loadRecentChecks(monitors: Monitor[]): void {
    if (monitors.length === 0) {
      this.checksByMonitor.set({});
      return;
    }

    const calls = monitors.reduce<Record<string, ReturnType<ApiService['getMonitorChecks']>>>(
      (acc, m) => {
        acc[m._id] = this.api.getMonitorChecks(m._id, TICK_COUNT).pipe(
          catchError(() => of([] as CheckResult[]))
        );
        return acc;
      },
      {}
    );

    forkJoin(calls)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.checksByMonitor.set(result);
        },
      });
  }

  uptimeTicks(monitorId: string): UptimeTick[] {
    return buildTicks(this.checksByMonitor()[monitorId] ?? []);
  }

  refreshOpenIncidents(): void {
    this.api.getIncidents({ status: 'OPEN', limit: 200 }).subscribe({
      next: (list) => this.openIncidents.set(list.length),
    });
  }

  applyPreset(kind: 'healthy' | 'flaky' | 'slow'): void {
    if (kind === 'healthy') {
      this.formName = 'Demo Healthy API';
      this.formUrl = 'http://127.0.0.1:5000/demo/healthy';
      this.formIntervalSec = 15;
    } else if (kind === 'flaky') {
      this.formName = 'Demo Flaky API';
      this.formUrl = 'http://127.0.0.1:5000/demo/flaky';
      this.formIntervalSec = 15;
    } else {
      this.formName = 'Demo Slow API';
      this.formUrl = 'http://127.0.0.1:5000/demo/slow';
      this.formIntervalSec = 15;
    }
  }

  openDrawer(): void {
    this.previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    this.formError.set(null);
    this.formOpen.set(true);
    setTimeout(() => this.drawerCloseButton?.nativeElement.focus(), 0);
  }

  closeDrawer(): void {
    this.formOpen.set(false);
    queueMicrotask(() => this.previouslyFocused?.focus());
  }

  createMonitor(): void {
    this.formError.set(null);
    this.formFieldErrors.set({});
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
      .pipe(finalize(() => this.submitting.set(false)))
      .subscribe({
        next: (created) => {
          this.monitors.update((list) => [created, ...list]);
          this.checksByMonitor.update((map) => ({ ...map, [created._id]: [] }));
          this.formName = '';
          this.formOpen.set(false);
          this.realtime.showToast('success', 'Monitor Created', `Scheduled ${created.name}`);
        },
        error: (err) => {
          const fieldErrors = extractFieldErrors(err);
          this.formFieldErrors.set(fieldErrors);
          this.formError.set(
            Object.keys(fieldErrors).length > 0
              ? null
              : extractError(err, 'Failed to create monitor.')
          );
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
        this.checksByMonitor.update((map) => {
          const next = { ...map };
          delete next[monitor._id];
          return next;
        });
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
