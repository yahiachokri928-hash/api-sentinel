import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  CheckResult,
  CreateLoadTestPayload,
  CreateMonitorPayload,
  Incident,
  IncidentStatus,
  IncidentType,
  LoadTestRun,
  Monitor,
} from '../models/api.models';

export const API_BASE_URL = 'http://127.0.0.1:5000';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/api`;

  getMonitors(): Observable<Monitor[]> {
    return this.http.get<Monitor[]>(`${this.base}/monitors`);
  }

  getMonitor(id: string): Observable<Monitor> {
    return this.http.get<Monitor>(`${this.base}/monitors/${id}`);
  }

  createMonitor(payload: CreateMonitorPayload): Observable<Monitor> {
    return this.http.post<Monitor>(`${this.base}/monitors`, payload);
  }

  updateMonitor(id: string, payload: Partial<CreateMonitorPayload>): Observable<Monitor> {
    return this.http.patch<Monitor>(`${this.base}/monitors/${id}`, payload);
  }

  toggleMonitor(id: string, isActive?: boolean): Observable<Monitor> {
    const body = typeof isActive === 'boolean' ? { isActive } : {};
    return this.http.patch<Monitor>(`${this.base}/monitors/${id}/toggle`, body);
  }

  triggerCheck(id: string): Observable<{ queued: boolean; monitorId: string }> {
    return this.http.post<{ queued: boolean; monitorId: string }>(
      `${this.base}/monitors/${id}/check`,
      {}
    );
  }

  deleteMonitor(id: string): Observable<{ deleted: boolean; id: string }> {
    return this.http.delete<{ deleted: boolean; id: string }>(`${this.base}/monitors/${id}`);
  }

  getMonitorChecks(id: string, limit = 40): Observable<CheckResult[]> {
    const params = new HttpParams().set('limit', String(limit));
    return this.http.get<CheckResult[]>(`${this.base}/monitors/${id}/checks`, { params });
  }

  getIncidents(filters?: {
    status?: IncidentStatus | '';
    type?: IncidentType | '';
    monitorId?: string;
    limit?: number;
  }): Observable<Incident[]> {
    let params = new HttpParams();
    if (filters?.status) params = params.set('status', filters.status);
    if (filters?.type) params = params.set('type', filters.type);
    if (filters?.monitorId) params = params.set('monitorId', filters.monitorId);
    if (filters?.limit) params = params.set('limit', String(filters.limit));
    return this.http.get<Incident[]>(`${this.base}/incidents`, { params });
  }

  getLoadTests(limit = 30): Observable<LoadTestRun[]> {
    const params = new HttpParams().set('limit', String(limit));
    return this.http.get<LoadTestRun[]>(`${this.base}/load-tests`, { params });
  }

  createLoadTest(payload: CreateLoadTestPayload): Observable<LoadTestRun> {
    return this.http.post<LoadTestRun>(`${this.base}/load-tests`, payload);
  }

  deleteLoadTest(id: string): Observable<{ deleted: boolean; id: string }> {
    return this.http.delete<{ deleted: boolean; id: string }>(`${this.base}/load-tests/${id}`);
  }
}
