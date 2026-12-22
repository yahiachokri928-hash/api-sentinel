import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import {
  Activity,
  AlertTriangle,
  Gauge,
  LucideAngularModule,
  X,
} from 'lucide-angular';
import { RealtimeService } from './services/realtime.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, LucideAngularModule],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  readonly realtime = inject(RealtimeService);

  readonly overviewIcon = Gauge;
  readonly incidentsIcon = AlertTriangle;
  readonly loadTestingIcon = Activity;
  readonly closeIcon = X;
}
