import type { SessionUser } from '../types';

export const hasPermission = (user: SessionUser, permission: string) => {
  const permissions = user.permissions ?? [];
  return permissions.includes('*') || permissions.includes(permission);
};

export const canManageLeave = (user: SessionUser) => {
  const roleHasAccess = ['COMPANY_ADMIN', 'SUPER_ADMIN', 'ADMIN'].includes(user.role);
  return roleHasAccess
    || hasPermission(user, 'leave.approve_manager')
    || hasPermission(user, 'leave.approve_hr');
};

export const canApproveLeave = (user: SessionUser, status: string) => {
  const roleHasAccess = ['COMPANY_ADMIN', 'SUPER_ADMIN', 'ADMIN'].includes(user.role);
  if (roleHasAccess) return true;
  if (status === 'PENDING_HR') return hasPermission(user, 'leave.approve_hr');
  // The pending-approvals API already returns only requests this person may act on,
  // including requests covered by an active approval delegation.
  if (status === 'PENDING_MANAGER') return true;
  return hasPermission(user, 'leave.approve_manager');
};

export const canRejectLeave = (user: SessionUser, status?: string) => {
  const roleHasAccess = ['COMPANY_ADMIN', 'SUPER_ADMIN', 'ADMIN'].includes(user.role);
  if (roleHasAccess) return true;
  if (status === 'PENDING_MANAGER') return true;
  return hasPermission(user, 'leave.approve_manager')
    || hasPermission(user, 'leave.approve_hr');
};
