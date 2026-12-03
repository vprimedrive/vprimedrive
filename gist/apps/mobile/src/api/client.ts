import type { ApiErrorBody, AuthTokens } from '@gist/shared';
import { useAuth } from '../store/auth';
import { apiBaseUrl } from './config';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;

async function refreshTokens(): Promise<boolean> {
  const tokens = useAuth.getState().tokens;
  if (!tokens) return false;
  try {
    const res = await fetch(`${apiBaseUrl()}/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: tokens.refreshToken }),
    });
    if (!res.ok) {
      await useAuth.getState().clear();
      return false;
    }
    const body = (await res.json()) as { tokens: AuthTokens };
    await useAuth.getState().setTokens(body.tokens);
    return true;
  } catch {
    return false; // offline: keep tokens, try again later
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  idempotencyKey?: string;
  auth?: boolean;
}

/** JSON fetch with auth, one automatic token refresh on 401, and friendly errors. */
export async function api<T = any>(path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  const { method = 'GET', body, query, idempotencyKey, auth = true } = opts;
  const qs = query
    ? '?' + Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')
    : '';
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
  const token = useAuth.getState().tokens?.accessToken;
  if (auth && token) headers.authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl()}${path}${qs}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'offline', "Can't reach the server. Check your connection.");
  }
  if (res.status === 401 && auth && !retried) {
    refreshing ??= refreshTokens().finally(() => { refreshing = null; });
    if (await refreshing) return api<T>(path, opts, true);
  }
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const err = (json as ApiErrorBody).error;
    throw new ApiError(res.status, err?.code ?? 'error', err?.message ?? 'Something went wrong.', err?.details);
  }
  return json as T;
}
