import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { tokenStorage } from '../lib/tokenStorage.js';

export function AccessDenied({ permission }) {
  return (
    <div className="min-h-[320px] flex items-center justify-center bg-[#F8FAFC] p-6">
      <div className="w-full max-w-lg rounded-lg border border-[#F7D4D6] bg-white p-6 text-center shadow-sm">
        <h1 className="text-lg font-bold text-[#EE0000]">You cannot open this page with your current access.</h1>
        <p className="mt-2 text-xs text-[#475467]">
          This screen needs a different duty. Ask HR or the Company Admin to assign it, or go back to your own dashboard.
        </p>
        {permission && (
          <p className="mt-3 font-mono text-[11px] text-[#475467]">Required permission: {permission}</p>
        )}
      </div>
    </div>
  );
}

export const ProtectedRoute = ({
  children,
  requiredRole,
  allowedRoles,
  requiredPermission,
  requiredPermissions,
  checkAccess,
}) => {
  const {
    user: contextUser,
    token: contextToken,
    loading,
    hasRole,
    hasPermission,
    hasAnyPermission,
    isSuperAdmin,
  } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F8FAFC] font-mono text-xs text-[#101828] space-y-2 select-none">
        <div className="w-8 h-8 rounded-full border-2 border-[#1570EF] border-t-transparent animate-spin" />
        <span className="text-[#1570EF] font-semibold">Authenticating Enclave Session...</span>
      </div>
    );
  }

  const token = contextToken || tokenStorage.getAccessToken();
  let user = contextUser || tokenStorage.getUser();

  if (typeof user === 'string') {
    try {
      user = JSON.parse(user);
    } catch {
      user = null;
    }
  }

  if (!token || !user) {
    return (
      <Navigate
        to="/login"
        state={{
          from: {
            pathname: location.pathname,
            search: location.search,
            hash: location.hash,
          },
        }}
        replace
      />
    );
  }

  const role = String(user.role || '').toUpperCase();
  const isImpersonating = !!sessionStorage.getItem('impersonation_active');
  if (
    user.mustChangePassword &&
    !isImpersonating &&
    location.pathname !== '/change-password'
  ) {
    return <Navigate to="/change-password" replace />;
  }

  if (
    ['COMPANY_ADMIN', 'ADMIN'].includes(role) &&
    !isImpersonating &&
    user.company?.onboardingCompleted === false &&
    location.pathname !== '/onboarding'
  ) {
    return <Navigate to="/onboarding" replace />;
  }

  // Staff must complete their employee profile before using the workspace.
  if (
    ['HR', 'MANAGER', 'HELPDESK', 'EMPLOYEE'].includes(role) &&
    !['COMPANY_ADMIN', 'ADMIN'].includes(role) &&
    !isImpersonating &&
    user.profileComplete === false &&
    location.pathname !== '/complete-profile'
  ) {
    return <Navigate to="/complete-profile" replace />;
  }

  const isHelpdesk = String(user.role || '').toUpperCase() === 'HELPDESK';
  if (
    isHelpdesk &&
    (window.location.pathname.startsWith('/company-admin') ||
      window.location.pathname.startsWith('/hr/'))
  ) {
    return <Navigate to="/helpdesk" replace />;
  }

  // Super Admin universal bypass
  if (isSuperAdmin || String(user.role || '').toUpperCase() === 'SUPER_ADMIN') {
    return children ? children : <Outlet />;
  }

  // 1. Dynamic Access Function Gate
  if (typeof checkAccess === 'function') {
    const granted = checkAccess(user, hasAnyPermission, hasPermission);
    if (!granted) {
      return <AccessDenied />;
    }
    return children ? children : <Outlet />;
  }

  // 2. Granular Single Permission Verification
  if (requiredPermission && !hasPermission(requiredPermission)) {
    return <AccessDenied permission={requiredPermission} />;
  }

  // 3. Multiple Permissions Verification (At least one match)
  if (Array.isArray(requiredPermissions) && requiredPermissions.length > 0) {
    if (!hasAnyPermission(requiredPermissions)) {
      return <AccessDenied permission={requiredPermissions.join(' or ')} />;
    }
  }

  // 4. Fallback Role Verification
  const targetRoles = [];
  if (Array.isArray(allowedRoles)) {
    targetRoles.push(...allowedRoles.map((r) => String(r).trim().toUpperCase()));
  }
  if (requiredRole) {
    targetRoles.push(String(requiredRole).trim().toUpperCase());
  }

  if (targetRoles.length > 0 && !hasRole(targetRoles)) {
    return <AccessDenied />;
  }

  return children ? children : <Outlet />;
};

export const Can = ({
  permission,
  permissions,
  role,
  roles,
  children,
  fallback = null,
}) => {
  const { hasPermission, hasAnyPermission, hasRole, isSuperAdmin, isCompanyAdmin } = useAuth();

  if (isSuperAdmin || isCompanyAdmin) return <>{children}</>;

  if (permission && !hasPermission(permission)) return fallback;
  if (Array.isArray(permissions) && permissions.length > 0 && !hasAnyPermission(permissions)) return fallback;
  if (role && !hasRole(role)) return fallback;
  if (Array.isArray(roles) && roles.length > 0 && !hasRole(roles)) return fallback;

  return <>{children}</>;
};

export default ProtectedRoute;