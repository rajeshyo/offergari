import { provideHttpClient } from '@angular/common/http';
import { provideZoneChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { RouteReuseStrategy, provideRouter, withPreloading } from '@angular/router';
import { IonicRouteStrategy, provideIonicAngular } from '@ionic/angular/standalone';
import { AppComponent } from './app/app.component';
import { routes } from './app/app.routes';
import { RolePreloading, detectLiteMode } from './app/core/performance';

// Old phones: no decorative animations, no page-slide transitions.
const lite = detectLiteMode();
if (lite) document.documentElement.classList.add('og-lite');

bootstrapApplication(AppComponent, {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true, runCoalescing: true }),
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    provideIonicAngular({ mode: 'md', hardwareBackButton: true, animated: !lite }),
    provideRouter(routes, withPreloading(RolePreloading)),
    provideHttpClient(),
  ],
})
  .then(() => ((window as unknown as { __ogBooted?: boolean }).__ogBooted = true))
  .catch((err) => console.error(err));
