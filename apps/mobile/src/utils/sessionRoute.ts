import type { SessionUser } from '../types';

export function sessionHome(user: SessionUser | null) {
  if (!user) return '/login';
  if (user.mustChangePassword) return '/change-password';
  const role = String(user.role || '').toUpperCase();
  if (['HR', 'MANAGER', 'HELPDESK', 'EMPLOYEE'].includes(role) && user.profileComplete === false) {
    return '/complete-profile';
  }
  return '/(tabs)/home';
}
