import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LucideAngularModule, RefreshCw } from 'lucide-angular';
import { ApiService } from '../../services/api.service';
import { RealtimeService } from '../../services/realtime.service';
import { Incident, IncidentStatus, IncidentType } from '../../models/api.models';
import { extractHttpError } from '../../utils/http-error';

@Component({
  selector: 'app-incidents',
  imports: [DatePipe, RouterLink, LucideAngularModule],
  templateUrl: './incidents.html',
})
export class IncidentsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  readonly refreshIcon = RefreshCw;

  readonly incidents = signal<Incident[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  statusFilter: IncidentStatus | '' = '';
  typeFilter: IncidentType | '' = '';

  readonly openCount = computed(
    () => this.incidents().filter((i) => i.status === 'OPEN').length
  );

  readonly downCount = computed(
    () => this.incidents().filter((i) => i.type === 'DOWN').length
  );

  readonly latencyCount = computed(
    () => this.incidents().filter((i) => i.type === 'HIGH_LATENCY').length
  );

  ngOnInit(): void {
    this.loadIncidents();

    this.realtime.incidentUpdated$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.loadIncidents();
      });
  }

  setStatusFilter(status: IncidentStatus | ''): void {
    this.statusFilter = status;
    this.loadIncidents();
  }

  setTypeFilter(type: IncidentType | ''): void {
    this.typeFilter = type;
    this.loadIncidents();
  }

  loadIncidents(): void {
    this.loading.set(true);
    this.error.set(null);

    this.api
      .getIncidents({
        status: this.statusFilter,
        type: this.typeFilter,
        limit: 100,
      })
      .subscribe({
        next: (list) => {
          this.incidents.set(list);
          this.loading.set(false);
        },
        error: (err) => {
          this.error.set(extractHttpError(err, 'Failed to load incidents.'));
          this.loading.set(false);
        },
      });
  }

  monitorName(inc: Incident): string {
    if (inc.monitorId && typeof inc.monitorId === 'object') {
      return inc.monitorId.name;
    }
    return 'Deleted monitor';
  }

  monitorLink(inc: Incident): string | null {
    if (inc.monitorId && typeof inc.monitorId === 'object') {
      return inc.monitorId._id;
    }
    return null;
  }
}
