import {
  clearAuthTokens,
  getAccessToken,
  getRefreshToken,
  storeAuthTokens,
} from './sessionStorage';
import { notifySessionExpired } from './sessionExpire';
import type { ApiEnvelope } from '../types';

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  bearerToken?: string;
  useSession?: boolean;
  retryOnUnauthorized?: boolean;
};

type RawRequestOptions = RequestOptions & {
  token?: string | null;
};

let refreshTask: Promise<string> | null = null;

const getApiUrl = (path: string) => {
  const baseUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
  if (!baseUrl) {
    throw new ApiError(
      'The API URL is not configured. Set EXPO_PUBLIC_API_URL to your reachable HTTPS API root, including /api/v1.',
      0
    );
  }

  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new ApiError('EXPO_PUBLIC_API_URL must start with http:// or https://.', 0);
  }
  if (!__DEV__ && !baseUrl.startsWith('https://')) {
    throw new ApiError('Production mobile builds require an HTTPS API URL.', 0);
  }

  return `${baseUrl}/${path.replace(/^\/+/, '')}`;
};

const parseErrorMessage = (payload: unknown, fallback: string) => {
  if (!payload || typeof payload !== 'object') return fallback;
  const value = payload as { message?: unknown; error?: unknown };
  if (typeof value.message === 'string' && value.message.trim()) return value.message;
  if (typeof value.error === 'string' && value.error.trim()) return value.error;
  return fallback;
};

const requestRaw = async <T>(path: string, options: RawRequestOptions = {}): Promise<T> => {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-OpsDeck-Client': 'mobile',
  };

  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const url = getApiUrl(path);

  let response: Response;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    response = await fetch(url, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'include',
      signal: controller.signal,
    });
  } catch {
    if (controller.signal.aborted) {
      throw new ApiError('The request timed out. Check your connection and try again.', 0);
    }
    throw new ApiError('Could not reach the OpsDeck API. Check your connection and API URL.', 0);
  } finally {
    clearTimeout(timeout);
  }

  if (response.status === 204) return undefined as T;

  const responseText = await response.text();
  let payload: ApiEnvelope<T> | { message?: string; error?: string } | null = null;

  if (responseText) {
    try {
      payload = JSON.parse(responseText) as ApiEnvelope<T>;
    } catch {
      throw new ApiError('The server returned an unreadable response.', response.status);
    }
  }

  if (!response.ok) {
    throw new ApiError(
      parseErrorMessage(payload, `Request failed with status ${response.status}.`),
      response.status
    );
  }

  if (!payload || !('data' in payload)) {
    throw new ApiError('The server response did not include the expected data.', response.status);
  }

  return payload.data as T;
};

export const refreshSessionToken = async () => {
  if (refreshTask) return refreshTask;

  refreshTask = (async () => {
    const refreshToken = await getRefreshToken();
    if (!refreshToken) {
      throw new ApiError('Your session expired. Please sign in again.', 401);
    }

    try {
      const tokens = await requestRaw<{ accessToken?: string; refreshToken?: string }>('/auth/refresh', {
        method: 'POST',
        body: { refreshToken },
        useSession: false,
      });

      if (!tokens.accessToken || !tokens.refreshToken) {
        throw new ApiError('The API did not return the rotated mobile session tokens.', 502);
      }

      await storeAuthTokens({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      });
      return tokens.accessToken;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        await clearAuthTokens();
        notifySessionExpired();
      }
      throw error;
    }
  })();

  try {
    return await refreshTask;
  } finally {
    refreshTask = null;
  }
};

export const apiRequest = async <T>(path: string, options: RequestOptions = {}): Promise<T> => {
  const useSession = options.useSession ?? !options.bearerToken;
  const token = options.bearerToken ?? (useSession ? await getAccessToken() : null);

  try {
    return await requestRaw<T>(path, { ...options, token });
  } catch (error) {
    const shouldRefresh = useSession
      && options.retryOnUnauthorized !== false
      && error instanceof ApiError
      && error.status === 401
      && Boolean(token);

    if (!shouldRefresh) throw error;

    const freshToken = await refreshSessionToken();
    return requestRaw<T>(path, { ...options, token: freshToken });
  }
};
