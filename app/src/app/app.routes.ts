import { Routes } from '@angular/router';
import { guestGuard, roleGuard } from './core/guards';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/login/login.page').then((m) => m.LoginPage),
  },
  // ---- Rider ----
  {
    path: 'rider',
    canActivate: [roleGuard('RIDER')],
    loadComponent: () => import('./pages/rider/home/rider-home.page').then((m) => m.RiderHomePage),
  },
  {
    path: 'rider/bidding/:id',
    canActivate: [roleGuard('RIDER')],
    loadComponent: () => import('./pages/rider/bidding/rider-bidding.page').then((m) => m.RiderBiddingPage),
  },
  {
    path: 'rider/ride/:id',
    canActivate: [roleGuard('RIDER')],
    loadComponent: () => import('./pages/rider/active/rider-active.page').then((m) => m.RiderActivePage),
  },
  {
    path: 'rider/profile',
    canActivate: [roleGuard('RIDER')],
    loadComponent: () => import('./pages/rider/profile/rider-profile.page').then((m) => m.RiderProfilePage),
  },
  // ---- Driver ----
  {
    path: 'driver',
    canActivate: [roleGuard('DRIVER')],
    loadComponent: () => import('./pages/driver/dashboard/driver-dashboard.page').then((m) => m.DriverDashboardPage),
  },
  {
    path: 'driver/profile',
    canActivate: [roleGuard('DRIVER')],
    loadComponent: () => import('./pages/driver/profile/driver-profile.page').then((m) => m.DriverProfilePage),
  },
  {
    path: 'driver/trip/:id',
    canActivate: [roleGuard('DRIVER')],
    loadComponent: () => import('./pages/driver/trip/driver-trip.page').then((m) => m.DriverTripPage),
  },
  // ---- Terms / privacy (no login needed) ----
  {
    path: 'legal/:doc',
    loadComponent: () => import('./pages/legal/legal.page').then((m) => m.LegalPage),
  },
  { path: '**', redirectTo: 'login' },
];
