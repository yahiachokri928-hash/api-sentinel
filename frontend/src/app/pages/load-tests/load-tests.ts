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
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { Chart, registerables } from 'chart.js';
import {
  LucideAngularModule,
  RefreshCw,
  Trash2,
} from 'lucide-angular';
import { ApiService } from '../../services/api.service';
import { RealtimeService } from '../../services/realtime.service';
import { LoadTestRun, Monitor } from '../../models/api.models';
import { extractHttpError } from '../../utils/http-error';

Chart.register(...registerables);

@Component({
  selector: 'app-load-tests',
  imports: [DatePipe, DecimalPipe, FormsModule, LucideAngularModule],
  templateUrl: './load-tests.html',
})
export class LoadTestsComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  readonly refreshIcon = RefreshCw;
  readonly trashIcon = Trash2;

  private readonly chartCanvasRef =
    viewChild<ElementRef<HTMLCanvasElement>>('compareCanvas');
  private chart: Chart | null = null;
  private chartCanvas: HTMLCanvasElement | null = null;

  readonly monitors = signal<Monitor[]>([]);
  readonly runs = signal<LoadTestRun[]>([]);
  readonly loading = signal(true);
  readonly submitting = signal(false);
  readonly busyId = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly formError = signal<string | null>(null);

  selectedMonitorId = '';
  targetUrl = 'http://127.0.0.1:5000/demo/healthy';
  vus = 10;
  durationSec = 5;

  readonly completedRuns = computed(() =>
    this.runs().filter((r) => r.status === 'COMPLETED' && r.metrics !== null)
  );

  constructor() {
    effect(() => {
      const canvas = this.chartCanvasRef()?.nativeElement ?? null;
      const completed = this.completedRuns();
      if (!canvas) {
        return;
      }
      this.syncChart(canvas, completed);
    });
  }

  ngOnInit(): void {
    const preselectedMonitorId = this.route.snapshot.queryParamMap.get('monitorId') ?? '';
    this.loadData(preselectedMonitorId);

    this.realtime.k6Finished$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.refreshRuns();
      });
  }

  loadData(preselectedMonitorId = ''): void {
    this.loading.set(true);
    this.error.set(null);

    forkJoin({
      monitors: this.api.getMonitors(),
      runs: this.api.getLoadTests(30),
    }).subscribe({
      next: ({ monitors, runs }) => {
        this.monitors.set(monitors);
        this.runs.set(runs);
        if (preselectedMonitorId && monitors.some((m) => m._id === preselectedMonitorId)) {
          this.selectedMonitorId = preselectedMonitorId;
          this.onMonitorChange(preselectedMonitorId);
        }
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(extractHttpError(err, 'Failed to load k6 test history.'));
        this.loading.set(false);
      },
    });
  }

  refreshRuns(): void {
    this.api.getLoadTests(30).subscribe({
      next: (runs) => this.runs.set(runs),
    });
  }

  onMonitorChange(monitorId: string): void {
    const match = this.monitors().find((m) => m._id === monitorId);
    if (match) {
      this.targetUrl = match.url;
    }
  }

  applyPreset(kind: 'healthy' | 'slow' | 'flaky'): void {
    this.selectedMonitorId = '';
    this.targetUrl = `http://127.0.0.1:5000/demo/${kind}`;
  }

  isPresetActive(kind: 'healthy' | 'slow' | 'flaky'): boolean {
    return !this.selectedMonitorId && this.targetUrl === `http://127.0.0.1:5000/demo/${kind}`;
  }

  launchTest(): void {
    this.formError.set(null);
    this.submitting.set(true);

    const payload = this.selectedMonitorId
      ? {
          monitorId: this.selectedMonitorId,
          vus: Number(this.vus),
          durationSec: Number(this.durationSec),
        }
      : {
          targetUrl: this.targetUrl.trim(),
          vus: Number(this.vus),
          durationSec: Number(this.durationSec),
        };

    this.api.createLoadTest(payload).subscribe({
      next: (run) => {
        this.runs.update((list) => [run, ...list]);
        this.submitting.set(false);
        this.realtime.showToast(
          'info',
          'k6 Test Started',
          `${run.vus} VUs for ${run.durationSec}s on ${run.targetUrl}`
        );
      },
      error: (err) => {
        this.formError.set(extractHttpError(err, 'Failed to launch k6 load test.'));
        this.submitting.set(false);
      },
    });
  }

  deleteRun(run: LoadTestRun): void {
    this.busyId.set(run._id);
    this.api.deleteLoadTest(run._id).subscribe({
      next: () => {
        this.runs.update((list) => list.filter((r) => r._id !== run._id));
        this.busyId.set(null);
      },
      error: (err) => {
        this.busyId.set(null);
        this.realtime.showToast('danger', 'Delete Failed', extractHttpError(err, 'Could not delete run'));
      },
    });
  }

  statusBadgeClass(status: LoadTestRun['status']): string {
    if (status === 'COMPLETED') return 'badge badge-up';
    if (status === 'FAILED') return 'badge badge-down';
    return 'badge badge-info';
  }

  targetTitle(url: string): string {
    try {
      const u = new URL(url);
      return `GET ${u.pathname === '/' ? u.host : u.pathname}`;
    } catch {
      return `GET ${url.slice(0, 24)}`;
    }
  }

  shortLabel(run: LoadTestRun): string {
    try {
      const u = new URL(run.targetUrl);
      const path = u.pathname === '/' ? u.host : u.pathname;
      return `${path} (${run.vus}u)`;
    } catch {
      return `${run.targetUrl.slice(0, 18)} (${run.vus}u)`;
    }
  }

  private syncChart(canvas: HTMLCanvasElement, completedDesc: LoadTestRun[]): void {
    const sample = [...completedDesc].slice(0, 6).reverse();
    const labels = sample.map((r) => this.shortLabel(r));

    const avgData = sample.map((r) => r.metrics?.avgMs ?? 0);
    const p50Data = sample.map((r) => r.metrics?.p50Ms ?? 0);
    const p95Data = sample.map((r) => r.metrics?.p95Ms ?? 0);
    const p99Data = sample.map((r) => r.metrics?.p99Ms ?? 0);

    if (this.chart && this.chartCanvas === canvas) {
      this.chart.data.labels = labels;
      this.chart.data.datasets[0].data = avgData;
      this.chart.data.datasets[1].data = p50Data;
      this.chart.data.datasets[2].data = p95Data;
      this.chart.data.datasets[3].data = p99Data;
      this.chart.update('none');
      return;
    }

    this.chart?.destroy();
    this.chartCanvas = canvas;
    this.chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Avg',
            data: avgData,
            backgroundColor: '#fafafa',
            borderRadius: 2,
            barPercentage: 0.9,
            categoryPercentage: 0.56,
          },
          {
            label: 'p50',
            data: p50Data,
            backgroundColor: '#10b981',
            borderRadius: 2,
            barPercentage: 0.9,
            categoryPercentage: 0.56,
          },
          {
            label: 'p95',
            data: p95Data,
            backgroundColor: '#f59e0b',
            borderRadius: 2,
            barPercentage: 0.9,
            categoryPercentage: 0.56,
          },
          {
            label: 'p99',
            data: p99Data,
            backgroundColor: '#f43f5e',
            borderRadius: 2,
            barPercentage: 0.9,
            categoryPercentage: 0.56,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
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
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${Number(ctx.parsed.y).toFixed(2)} ms`,
            },
          },
        },
        scales: {
          x: {
            ticks: {
              color: '#71717a',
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
