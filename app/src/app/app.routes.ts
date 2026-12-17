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
  {
    path: 'rider/history',
    canActivate: [roleGuard('RIDER')],
    loadComponent: () => import('./pages/history/ride-history.page').then((m) => m.RideHistoryPage),
  },
  {
    path: 'rider/refer',
    canActivate: [roleGuard('RIDER')],
    loadComponent: () => import('./pages/refer/refer.page').then((m) => m.ReferPage),
  },
  {
    path: 'rider/drive',
    canActivate: [roleGuard('RIDER')],
    loadComponent: () => import('./pages/drive/drive-apply.page').then((m) => m.DriveApplyPage),
  },
  {
    path: 'rider/support',
    canActivate: [roleGuard('RIDER')],
    loadComponent: () => import('./pages/support/support.page').then((m) => m.SupportPage),
  },
  {
    // driver's QR / booking link
    path: 'd/:code',
    loadComponent: () => import('./pages/fav-link/fav-link.page').then((m) => m.FavLinkPage),
  },
  {
    path: 'driver/my-rate',
    canActivate: [roleGuard('DRIVER')],
    loadComponent: () => import('./pages/driver/my-rate/my-rate.page').then((m) => m.MyRatePage),
  },
  {
    path: 'driver/requests',
    canActivate: [roleGuard('DRIVER')],
    loadComponent: () => import('./pages/driver/requests/driver-requests.page').then((m) => m.DriverRequestsPage),
  },
  {
    path: 'driver/my-qr',
    canActivate: [roleGuard('DRIVER')],
    loadComponent: () => import('./pages/driver/my-qr/my-qr.page').then((m) => m.MyQrPage),
  },
  {
    path: 'driver/support',
    canActivate: [roleGuard('DRIVER')],
    loadComponent: () => import('./pages/support/support.page').then((m) => m.SupportPage),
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
  {
    path: 'driver/history',
    canActivate: [roleGuard('DRIVER')],
    loadComponent: () => import('./pages/history/ride-history.page').then((m) => m.RideHistoryPage),
  },
  {
    path: 'driver/earnings',
    canActivate: [roleGuard('DRIVER')],
    loadComponent: () => import('./pages/driver/earnings/driver-earnings.page').then((m) => m.DriverEarningsPage),
  },
  {
    path: 'driver/refer',
    canActivate: [roleGuard('DRIVER')],
    loadComponent: () => import('./pages/refer/refer.page').then((m) => m.ReferPage),
  },
  // ---- Terms / privacy (no login needed) ----
  {
    path: 'legal/:doc',
    loadComponent: () => import('./pages/legal/legal.page').then((m) => m.LegalPage),
  },
  { path: '**', redirectTo: 'login' },
];
