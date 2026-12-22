import { Injectable, OnDestroy, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { io, Socket } from 'socket.io-client';
import { API_BASE_URL } from './api.service';
import {
  CheckCompletedEvent,
  IncidentUpdatedEvent,
  K6FinishedEvent,
  ToastNotice,
} from '../models/api.models';

@Injectable({ providedIn: 'root' })
export class RealtimeService implements OnDestroy {
  private readonly socket: Socket;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private toastSeq = 0;

  readonly connected = signal(false);
  readonly toast = signal<ToastNotice | null>(null);

  readonly checkCompleted$ = new Subject<CheckCompletedEvent>();
  readonly incidentUpdated$ = new Subject<IncidentUpdatedEvent>();
  readonly k6Finished$ = new Subject<K6FinishedEvent>();

  constructor() {
    this.socket = io(API_BASE_URL || window.location.origin, {
      transports: ['websocket', 'polling'],
      reconnection: true,
    });

    this.socket.on('connect', () => {
      this.connected.set(true);
    });

    this.socket.on('disconnect', () => {
      this.connected.set(false);
    });

    this.socket.on('check:completed', (payload: CheckCompletedEvent) => {
      this.checkCompleted$.next(payload);
    });

    this.socket.on('incident:updated', (payload: IncidentUpdatedEvent) => {
      this.incidentUpdated$.next(payload);
      if (payload.action === 'OPENED') {
        const kind = payload.type === 'DOWN' ? 'danger' : 'warning';
        const title = payload.type === 'DOWN' ? 'Service DOWN' : 'High Latency Detected';
        this.showToast(
          kind,
          title,
          `${payload.monitorName}: ${payload.lastError ?? 'Threshold exceeded'}`
        );
      } else {
        this.showToast(
          'success',
          'Incident Resolved',
          `${payload.monitorName} recovered (${payload.durationSec ?? 0}s)`
        );
      }
    });

    this.socket.on('k6:finished', (payload: K6FinishedEvent) => {
      this.k6Finished$.next(payload);
      if (payload.status === 'COMPLETED' && payload.metrics) {
        this.showToast(
          'info',
          'k6 Load Test Complete',
          `${payload.targetUrl} - p95: ${payload.metrics.p95Ms}ms, err: ${payload.metrics.errorRate}%`
        );
      } else {
        this.showToast(
          'danger',
          'k6 Load Test Failed',
          payload.errorMessage ?? 'Check backend logs'
        );
      }
    });
  }

  showToast(kind: ToastNotice['kind'], title: string, message: string): void {
    this.toastSeq += 1;
    this.toast.set({ id: this.toastSeq, kind, title, message });

    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }

    this.toastTimer = setTimeout(() => {
      this.toast.set(null);
      this.toastTimer = null;
    }, 5500);
  }

  dismissToast(): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.toast.set(null);
  }

  ngOnDestroy(): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    this.socket.disconnect();
    this.checkCompleted$.complete();
    this.incidentUpdated$.complete();
    this.k6Finished$.complete();
  }
}
