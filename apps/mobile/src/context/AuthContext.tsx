import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ApiError, apiRequest, refreshSessionToken } from '../services/api';
import { onSessionExpired } from '../services/sessionExpire';
import {
  clearAuthTokens,
  getAccessToken,
  getRefreshToken,
  storeAuthTokens,
} from '../services/sessionStorage';
import type { LoginSession, SessionUser } from '../types';

type AuthContextValue = {
  user: SessionUser | null;
  isLoading: boolean;
  sessionError: string | null;
  establishSession: (session: LoginSession) => Promise<void>;
  refreshUser: () => Promise<void>;
  retrySession: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const hydrateSession = useCallback(async () => {
    setIsLoading(true);
    setSessionError(null);
    try {
      const [accessToken, refreshToken] = await Promise.all([getAccessToken(), getRefreshToken()]);
      if (!accessToken && !refreshToken) {
        setUser(null);
        return;
      }

      if (!accessToken && refreshToken) await refreshSessionToken();
      const currentUser = await apiRequest<SessionUser>('/auth/me');
      setUser(currentUser);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        await clearAuthTokens();
        setUser(null);
      } else {
        setSessionError(error instanceof Error ? error.message : 'Could not verify your session.');
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void hydrateSession();
  }, [hydrateSession]);

  useEffect(() => {
    return onSessionExpired(() => {
      setUser(null);
      setSessionError(null);
      setIsLoading(false);
    });
  }, []);

  const establishSession = useCallback(async (session: LoginSession) => {
    if (!session.accessToken || !session.refreshToken) {
      throw new ApiError(
        'The API did not return the mobile refresh token. Deploy the mobile-auth API update before signing in.',
        502
      );
    }

    await storeAuthTokens({
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
    });

    try {
      const currentUser = await apiRequest<SessionUser>('/auth/me');
      setUser(currentUser);
      setSessionError(null);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        await clearAuthTokens();
      } else {
        setSessionError(error instanceof Error ? error.message : 'Could not verify your session.');
      }
      throw error;
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const currentUser = await apiRequest<SessionUser>('/auth/me');
    setUser(currentUser);
  }, []);

  const signOut = useCallback(async () => {
    const accessToken = await getAccessToken();
    const refreshToken = await getRefreshToken();
    let requestError: unknown;

    try {
      if (accessToken) {
        await apiRequest('/auth/logout', {
          method: 'POST',
          body: { refreshToken },
          bearerToken: accessToken,
          useSession: false,
          retryOnUnauthorized: false,
        });
      }
    } catch (error) {
      requestError = error;
    } finally {
      await clearAuthTokens();
      setUser(null);
    }

    if (requestError) throw requestError;
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    user,
    isLoading,
    sessionError,
    establishSession,
    refreshUser,
    retrySession: hydrateSession,
    signOut,
  }), [user, isLoading, sessionError, establishSession, refreshUser, hydrateSession, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider.');
  return context;
};
