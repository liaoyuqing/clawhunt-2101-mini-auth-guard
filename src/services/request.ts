import { PRE_EXPIRE_MS } from '../config';
import { HttpError, HttpOptions, rawRequest } from './http';
import { getAuth, relogin } from './auth';

export interface RequestConfig extends HttpOptions {
  path: string;
  auth?: boolean;
  replayOn401?: boolean;
}

function needsPreRefresh(): boolean {
  const auth = getAuth();
  if (!auth.token) return false;
  return auth.expires_at - Date.now() < PRE_EXPIRE_MS;
}

function withAuthHeader(options: HttpOptions): HttpOptions {
  const auth = getAuth();
  const header = { ...(options.header || {}) };
  if (auth.token) header.Authorization = 'Bearer ' + auth.token;
  return { ...options, header };
}

export async function request<T>(config: RequestConfig): Promise<T> {
  const useAuth = config.auth !== false;
  if (useAuth && needsPreRefresh()) {
    await relogin();
  }
  const send = (): Promise<T> => {
    const options = useAuth ? withAuthHeader(config) : config;
    return rawRequest<T>(config.path, options);
  };
  try {
    return await send();
  } catch (error) {
    if (useAuth && config.replayOn401 !== false && error instanceof HttpError && error.statusCode === 401) {
      await relogin();
      return send();
    }
    throw error;
  }
}
