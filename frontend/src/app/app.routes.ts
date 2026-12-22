import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/overview/overview').then((m) => m.OverviewComponent),
  },
  {
    path: 'monitors/:id',
    loadComponent: () =>
      import('./pages/monitor-detail/monitor-detail').then(
        (m) => m.MonitorDetailComponent
      ),
  },
  {
    path: 'incidents',
    loadComponent: () =>
      import('./pages/incidents/incidents').then((m) => m.IncidentsComponent),
  },
  {
    path: 'load-tests',
    loadComponent: () =>
      import('./pages/load-tests/load-tests').then((m) => m.LoadTestsComponent),
  },
  {
    path: '**',
    redirectTo: '',
  },
];
