import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { apiClient } from '../lib/apiClient.js';
import { tokenStorage } from '../lib/tokenStorage.js';
import { getDefaultPermissionsForRole, hasUserPermission } from '../config/permissions.js';

export const AuthContext = createContext(null);

/**
 * Pure Capability-Driven SaaS Landing Resolver
 */
export const resolveHomeRoute = (user) => {
  if (!user) return '/login';

  if (user.mustChangePassword) {
    return '/change-password';
  }

  const role = String(user.role || '').trim().toUpperCase();

  // 1. Root Platform Super Admin
  if (role === 'SUPER_ADMIN' || user.isSuperAdmin) {
    return '/super-admin/telemetry';
  }

  if (role === 'HELPDESK') return '/helpdesk';

  // 2. Tenant Owner / System Administrator
  if (['COMPANY_ADMIN', 'ADMIN'].includes(role) || user.isCompanyOwner) {
    return '/company-admin/overview';
  }

  // Compile active permission strings
  const permsList = Array.isArray(user.permissions)
    ? user.permissions
    : getDefaultPermissionsForRole(role);

  const permissionsSet = new Set(permsList);
  const can = (permission) => permissionsSet.has('*') || permissionsSet.has(permission);

  // Employees and custom-role staff stay on a page they can actually open.
  if (role === 'EMPLOYEE') {
    if (can('helpdesk.read')) return '/company-admin/helpdesk';
    if (can('employee.read')) return '/company-admin/overview';
    if (can('payroll.read') || can('payroll.run')) return '/company-admin/payroll';
    if (can('finance.view_dashboard') || can('finance.read_expense')) return '/company-admin/finance';
    return '/employee/dashboard';
  }

  if (role === 'HR' || role === 'MANAGER') {
    return can('employee.read') ? '/company-admin/overview' : '/employee/dashboard';
  }

  if (can('employee.read') || can('leave.read') || can('attendance.read') || can('payroll.read')) {
    return '/company-admin/overview';
  }

  if (can('attendance.view_team')) {
    return '/shift-incharge/dashboard';
  }

  return '/employee/dashboard';
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => tokenStorage.getUser());
  const [token, setToken] = useState(() => tokenStorage.getAccessToken());
  const [loading, setLoading] = useState(true);

  // 1. Initial Session Hydration & Refresh Method
  const hydrateSession = useCallback(async () => {
    const storedToken = tokenStorage.getAccessToken();
    if (!storedToken) {
      setUser(null);
      setToken(null);
      setLoading(false);
      return;
    }

    try {
      const res = await apiClient.get('/auth/me');
      const payload = res.data?.data || res.data;
      const freshUser = payload.user || payload;

      if (freshUser) {
        if (!Array.isArray(freshUser.permissions)) {
          freshUser.permissions = getDefaultPermissionsForRole(freshUser.role);
        }
        setUser(freshUser);
        tokenStorage.setUser(freshUser);
      }
    } catch (err) {
      console.warn('Session hydration failed:', err.message);
      const cached = tokenStorage.getUser();
      if (!cached) {
        tokenStorage.clearTokens();
        setUser(null);
        setToken(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  // ✅ NEW: Industry-standard live user sync/refresh method for RBAC capability updates
  const refreshUser = useCallback(async () => {
    try {
      const res = await apiClient.get('/auth/me');
      const payload = res.data?.data || res.data;
      const freshUser = payload.user || payload;

      if (freshUser) {
        if (!Array.isArray(freshUser.permissions)) {
          freshUser.permissions = getDefaultPermissionsForRole(freshUser.role);
        }
        setUser(freshUser);
        tokenStorage.setUser(freshUser);
      }
      return freshUser || null;
    } catch (err) {
      console.error('Your latest access could not be refreshed. Sign in again.', err);
      return null;
    }
  }, []);

  useEffect(() => {
    hydrateSession();
    const handleSessionExpired = () => logout();
    window.addEventListener('auth:session-expired', handleSessionExpired);
    return () => window.removeEventListener('auth:session-expired', handleSessionExpired);
  }, [hydrateSession]);

  // 2. Login Flow
  const login = async (email, password) => {
    try {
      const response = await apiClient.post('/auth/login', { email, password });
      const payload = response.data?.data || response.data || {};

      if (payload.requires2FA || payload.challengeToken || payload.mfaRequired) {
        return {
          requires2FA: true,
          challengeToken: payload.challengeToken || payload.tempToken,
          isEnrolled: payload.isEnrolled ?? (payload.qrCode ? false : true),
          qrCode: payload.qrCode || payload.qrCodeDataUrl || null,
          secret: payload.secret || null,
        };
      }

      const accessToken = payload.accessToken || payload.token;
      const refreshToken = payload.refreshToken;
      let userData = payload.user || payload.employee;

      if (!accessToken || !userData) {
        throw new Error('Malformed login response: Missing token or user object.');
      }

      if (!Array.isArray(userData.permissions)) {
        userData.permissions = getDefaultPermissionsForRole(userData.role);
      }

      tokenStorage.setAccessToken(accessToken);
      if (refreshToken) tokenStorage.setRefreshToken(refreshToken);
      tokenStorage.setUser(userData);

      setToken(accessToken);
      setUser(userData);

      return {
        requires2FA: false,
        user: userData,
        homeRoute: resolveHomeRoute(userData),
      };
    } catch (error) {
      throw error;
    }
  };

  // 3. 2FA Verification Flow (TOTP or one-time recovery code)
  const verify2FA = async (challengeToken, code, isEnrolled = true, recoveryCode = null) => {
    setLoading(true);
    try {
      const cleanRecovery = String(recoveryCode || '').trim();
      const cleanCode = String(code || '').replace(/\D/g, '').slice(0, 6);

      const requestConfig = {
        headers: { Authorization: `Bearer ${challengeToken}` },
      };

      if (!isEnrolled && !cleanRecovery) {
        await apiClient.post(
          '/auth/2fa/confirm',
          { code: cleanCode, challengeToken },
          requestConfig
        );
      }

      const verifyBody = cleanRecovery
        ? { recoveryCode: cleanRecovery, challengeToken }
        : { totpToken: cleanCode, code: cleanCode, challengeToken };

      const response = await apiClient.post(
        '/auth/2fa/verify-login',
        verifyBody,
        requestConfig
      );

      const payload = response.data?.data || response.data || {};
      const accessToken = payload.accessToken || payload.token;
      let userData = payload.user;

      if (accessToken && userData) {
        if (!Array.isArray(userData.permissions)) {
          userData.permissions = getDefaultPermissionsForRole(userData.role);
        }

        tokenStorage.setAccessToken(accessToken);
        if (payload.refreshToken) tokenStorage.setRefreshToken(payload.refreshToken);
        tokenStorage.setUser(userData);

        setToken(accessToken);
        setUser(userData);
      }

      if (!accessToken || !userData) {
        throw new Error('Malformed authentication response. Please try again.');
      }

      setLoading(false);
      return { user: userData, homeRoute: resolveHomeRoute(userData) };
    } catch (err) {
      setLoading(false);
      throw err;
    }
  };

  const logout = () => {
    tokenStorage.clearTokens();
    setUser(null);
    setToken(null);
    window.location.href = '/login';
  };

  const isSuperAdmin = useMemo(() => {
    return String(user?.role || '').trim().toUpperCase() === 'SUPER_ADMIN';
  }, [user]);

  const isCompanyAdmin = useMemo(() => {
    const r = String(user?.role || '').trim().toUpperCase();
    return isSuperAdmin || r === 'COMPANY_ADMIN' || r === 'ADMIN' || Boolean(user?.isCompanyOwner);
  }, [user, isSuperAdmin]);

  const hasPermission = useCallback(
    (requiredPermission) => {
      if (!user) return false;
      if (isSuperAdmin || isCompanyAdmin) return true;
      return hasUserPermission(user, requiredPermission);
    },
    [user, isSuperAdmin, isCompanyAdmin]
  );

  const hasAnyPermission = useCallback(
    (permissions = []) => {
      if (!user) return false;
      if (isSuperAdmin || isCompanyAdmin) return true;
      if (!Array.isArray(permissions) || permissions.length === 0) return true;
      return permissions.some((perm) => hasPermission(perm));
    },
    [user, isSuperAdmin, isCompanyAdmin, hasPermission]
  );

  const hasAllPermissions = useCallback(
    (permissions = []) => {
      if (!user) return false;
      if (isSuperAdmin || isCompanyAdmin) return true;
      if (!Array.isArray(permissions) || permissions.length === 0) return true;
      return permissions.every((perm) => hasPermission(perm));
    },
    [user, isSuperAdmin, isCompanyAdmin, hasPermission]
  );

  const hasRole = useCallback(
    (roleOrRoles) => {
      if (!user) return false;
      const currentRole = String(user.role || '').trim().toUpperCase();
      if (Array.isArray(roleOrRoles)) {
        return roleOrRoles.map((r) => String(r).trim().toUpperCase()).includes(currentRole);
      }
      return currentRole === String(roleOrRoles).trim().toUpperCase();
    },
    [user]
  );

  const contextValue = useMemo(
    () => ({
      user,
      token,
      loading,
      isLoading: loading,
      isAuthenticated: Boolean(token && user),
      isSuperAdmin,
      isCompanyAdmin,
      login,
      verify2FA,
      logout,
      refreshUser, // ✅ Exposed to application components
      hasRole,
      hasPermission,
      hasAnyPermission,
      hasAllPermissions,
      resolveHomeRoute: () => resolveHomeRoute(user),
    }),
    [
      user,
      token,
      loading,
      isSuperAdmin,
      isCompanyAdmin,
      refreshUser,
      hasRole,
      hasPermission,
      hasAnyPermission,
      hasAllPermissions,
    ]
  );

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}