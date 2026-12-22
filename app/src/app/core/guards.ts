import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Role } from './models';
import { SessionStore } from './session.store';

/** Only for logged-in users with the given role. */
export const roleGuard =
  (role: Role): CanActivateFn =>
  () => {
    const s = inject(SessionStore);
    const router = inject(Router);
    if (!s.isLoggedIn()) return router.parseUrl(`/login?role=${role}`);
    if (s.role() !== role) return router.parseUrl(s.role() === 'DRIVER' ? '/driver' : '/rider');
    return true;
  };

/** Login screen: skip it when already logged in. */
export const guestGuard: CanActivateFn = () => {
  const s = inject(SessionStore);
  if (!s.isLoggedIn()) return true;
  return inject(Router).parseUrl(s.role() === 'DRIVER' ? '/driver' : '/rider');
};
