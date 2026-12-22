import {
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { Chart, registerables } from 'chart.js';
import {
  ChevronLeft,
  ExternalLink,
  LucideAngularModule,
} from 'lucide-angular';
import { ApiService } from '../../services/api.service';
import { RealtimeService } from '../../services/realtime.service';
import { CheckResult, Incident, Monitor } from '../../models/api.models';
import { extractHttpError } from '../../utils/http-error';

Chart.register(...registerables);

@Component({
  selector: 'app-monitor-detail',
  imports: [DatePipe, DecimalPipe, RouterLink, LucideAngularModule],
  templateUrl: './monitor-detail.html',
})
export class MonitorDetailComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  readonly backIcon = ChevronLeft;
  readonly externalIcon = ExternalLink;

  private readonly latencyCanvas =
    viewChild<ElementRef<HTMLCanvasElement>>('latencyCanvas');
  private chart: Chart<'line', number[], string> | null = null;
  private chartCanvas: HTMLCanvasElement | null = null;
  private monitorId = '';

  readonly monitor = signal<Monitor | null>(null);
  readonly checks = signal<CheckResult[]>([]);
  readonly incidents = signal<Incident[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  readonly uptimePct = computed(() => {
    const list = this.checks();
    if (list.length === 0) return null;
    const up = list.filter((c) => c.isUp).length;
    return (up / list.length) * 100;
  });

  readonly avgLatency = computed(() => {
    const list = this.checks();
    if (list.length === 0) return null;
    const sum = list.reduce((acc, c) => acc + c.latencyMs, 0);
    return sum / list.length;
  });

  readonly p95Latency = computed(() => {
    const list = this.checks().map((c) => c.latencyMs);
    if (list.length === 0) return null;
    list.sort((a, b) => a - b);
    const idx = Math.min(list.length - 1, Math.ceil(0.95 * list.length) - 1);
    return list[idx];
  });

  constructor() {
    effect(() => {
      const canvas = this.latencyCanvas()?.nativeElement ?? null;
      const list = this.checks();
      if (!canvas) {
        return;
      }
      this.syncChart(canvas, list);
    });
  }

  ngOnInit(): void {
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const id = params.get('id') ?? '';
        if (!id) {
          this.error.set('Invalid monitor ID.');
          this.loading.set(false);
          return;
        }
        this.monitorId = id;
        this.loadAll();
      });

    this.realtime.checkCompleted$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt) => {
        if (evt.monitorId !== this.monitorId) return;

        this.monitor.update((m) =>
          m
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

        this.checks.update((list) => [nextCheck, ...list].slice(0, 40));
      });

    this.realtime.incidentUpdated$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt) => {
        if (evt.monitorId !== this.monitorId) return;
        this.reloadIncidents();
      });
  }

  loadAll(): void {
    this.loading.set(true);
    this.error.set(null);

    forkJoin({
      monitor: this.api.getMonitor(this.monitorId),
      checks: this.api.getMonitorChecks(this.monitorId, 40),
      incidents: this.api.getIncidents({ monitorId: this.monitorId, limit: 30 }),
    }).subscribe({
      next: ({ monitor, checks, incidents }) => {
        this.monitor.set(monitor);
        this.checks.set(checks);
        this.incidents.set(incidents);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(extractHttpError(err, 'Failed to load monitor details.'));
        this.loading.set(false);
      },
    });
  }

  reloadIncidents(): void {
    this.api.getIncidents({ monitorId: this.monitorId, limit: 30 }).subscribe({
      next: (list) => this.incidents.set(list),
    });
  }

  runCheckNow(): void {
    const m = this.monitor();
    if (!m) return;
    this.busy.set(true);
    this.api.triggerCheck(m._id).subscribe({
      next: () => {
        this.busy.set(false);
        this.realtime.showToast('info', 'Check Queued', `Manual check sent for ${m.name}`);
      },
      error: (err) => {
        this.busy.set(false);
        this.realtime.showToast('danger', 'Check Failed', extractHttpError(err, 'Could not queue check'));
      },
    });
  }

  toggleMonitor(): void {
    const m = this.monitor();
    if (!m) return;
    this.busy.set(true);
    this.api.toggleMonitor(m._id).subscribe({
      next: (updated) => {
        this.monitor.set(updated);
        this.busy.set(false);
      },
      error: (err) => {
        this.busy.set(false);
        this.realtime.showToast('danger', 'Toggle Failed', extractHttpError(err, 'Could not toggle monitor'));
      },
    });
  }

  deleteMonitor(): void {
    const m = this.monitor();
    if (!m) return;
    this.busy.set(true);
    this.api.deleteMonitor(m._id).subscribe({
      next: () => {
        this.busy.set(false);
        void this.router.navigate(['/']);
      },
      error: (err) => {
        this.busy.set(false);
        this.realtime.showToast('danger', 'Delete Failed', extractHttpError(err, 'Could not delete monitor'));
      },
    });
  }

  badgeClass(m: Monitor): string {
    if (!m.isActive) return 'badge badge-paused';
    switch (m.status) {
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

  checkBadgeClass(c: CheckResult): string {
    if (!c.isUp) return 'badge badge-down';
    if (c.isLatencyAnomaly) return 'badge badge-degraded';
    return 'badge badge-up';
  }

  checkLabel(c: CheckResult): string {
    if (!c.isUp) return 'FAIL';
    if (c.isLatencyAnomaly) return 'SLOW';
    return 'UP';
  }

  private syncChart(canvas: HTMLCanvasElement, checksDesc: CheckResult[]): void {
    const ordered = [...checksDesc].reverse();
    const labels = ordered.map((c) => {
      const d = new Date(c.checkedAt);
      return d.toLocaleTimeString('en-GB', { hour12: false });
    });
    const values = ordered.map((c) => c.latencyMs);
    const pointColors = ordered.map((c) => {
      if (!c.isUp) return '#f43f5e';
      if (c.isLatencyAnomaly) return '#f59e0b';
      return '#10b981';
    });

    if (this.chart && this.chartCanvas === canvas) {
      this.chart.data.labels = labels;
      const ds = this.chart.data.datasets[0];
      ds.data = values;
      ds.pointBackgroundColor = pointColors;
      ds.pointBorderColor = pointColors;
      this.chart.update('none');
      return;
    }

    this.chart?.destroy();
    this.chartCanvas = canvas;
    this.chart = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Response Time (ms)',
            data: values,
            borderColor: '#10b981',
            backgroundColor: 'rgba(16, 185, 129, 0.08)',
            pointBackgroundColor: pointColors,
            pointBorderColor: pointColors,
            pointRadius: 3.5,
            pointHoverRadius: 5,
            borderWidth: 2,
            tension: 0.32,
            fill: true,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: {
          mode: 'index',
          intersect: false,
        },
        plugins: {
          legend: {
            display: false,
          },
          tooltip: {
            backgroundColor: '#141417',
            borderColor: '#2e2e33',
            borderWidth: 1,
            titleColor: '#a1a1aa',
            bodyColor: '#fafafa',
            titleFont: { family: "'JetBrains Mono', monospace", size: 11 },
            bodyFont: { family: "'JetBrains Mono', monospace", size: 12 },
            padding: 10,
            cornerRadius: 6,
            displayColors: false,
            callbacks: {
              label: (ctx) => `${Number(ctx.parsed.y).toFixed(2)} ms`,
            },
          },
        },
        scales: {
          x: {
            ticks: {
              color: '#71717a',
              maxTicksLimit: 8,
              font: { family: "'JetBrains Mono', monospace", size: 11 },
            },
            grid: { display: false },
            border: { color: '#222226' },
          },
          y: {
            beginAtZero: true,
            ticks: {
              color: '#71717a',
              font: { family: "'JetBrains Mono', monospace", size: 11 },
              callback: (v) => `${v} ms`,
            },
            grid: { color: 'rgba(255, 255, 255, 0.05)' },
            border: { display: false },
          },
        },
      },
    });
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
    this.chart = null;
    this.chartCanvas = null;
  }
}
