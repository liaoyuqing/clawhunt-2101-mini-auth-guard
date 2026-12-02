import {
  ALLOWED_REDIRECT_PREFIXES,
  AUTH_PAGE_PATH,
  AUTH_STORAGE_KEY,
  DEFAULT_HOME_PAGE,
  LOGIN_PATH,
  ME_PATH,
  RETRY_DELAYS,
} from '../config';
import { AuthSnapshot, AuthStatus, LoginResponsePayload, emptySnapshot } from '../types';
import { rawRequest } from './http';
import { logger } from '../utils/logger';
import * as authStore from '../store/auth';

let loginPromise: Promise<AuthSnapshot> | null = null;
interface PendingDelay {
  timer: ReturnType<typeof setTimeout>;
  reject: (error: Error) => void;
}
let pendingDelays: PendingDelay[] = [];
let retryCancelled = false;

function removeDelay(timer: ReturnType<typeof setTimeout>): void {
  pendingDelays = pendingDelays.filter((item) => item.timer !== timer);
}

function delay(ms: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      removeDelay(timer);
      resolve();
    }, ms);
    pendingDelays.push({ timer, reject });
  });
}

export function stopRetryTimers(): void {
  retryCancelled = true;
  for (const item of pendingDelays.slice()) {
    clearTimeout(item.timer);
    item.reject(new Error('retry cancelled'));
  }
  pendingDelays = [];
}

export function resetAuthForTest(): void {
  loginPromise = null;
  retryCancelled = false;
  for (const item of pendingDelays.slice()) clearTimeout(item.timer);
  pendingDelays = [];
  authStore.resetState();
}

function readCachedAuth(): AuthSnapshot | null {
  try {
    const raw = wx.getStorageSync(AUTH_STORAGE_KEY);
    if (!raw) return null;
    if (typeof raw === 'string') return JSON.parse(raw) as AuthSnapshot;
    return raw as AuthSnapshot;
  } catch (error) {
    logger.warn('read auth cache failed', { error: String(error) });
    return null;
  }
}

function writeCachedAuth(snapshot: AuthSnapshot): void {
  try {
    wx.setStorageSync(AUTH_STORAGE_KEY, {
      token: snapshot.token,
      expires_at: snapshot.expires_at,
      auth_status: snapshot.auth_status,
      enterprise_role: snapshot.enterprise_role,
    });
  } catch (error) {
    logger.warn('write auth cache failed', { error: String(error) });
  }
}

function normalizeStatus(status?: string): AuthStatus {
  if (status === 'verified' || status === 'pending' || status === 'unverified') return status;
  return 'none';
}

function buildSnapshot(payload: LoginResponsePayload): AuthSnapshot {
  let expiresAt: number;
  if (typeof payload.expires_at === 'number') {
    expiresAt = payload.expires_at;
  } else if (typeof payload.expires_in === 'number') {
    expiresAt = Date.now() + payload.expires_in * 1000;
  } else {
    expiresAt = Date.now();
  }
  return {
    token: payload.token || '',
    expires_at: expiresAt,
    auth_status: normalizeStatus(payload.auth_status),
    enterprise_role: payload.enterprise_role || '',
  };
}

function wxLogin(): Promise<string> {
  return new Promise((resolve, reject) => {
    wx.login({
      success(res: { code?: string }) {
        if (res && res.code) resolve(res.code);
        else reject(new Error('wx.login returned no code'));
      },
      fail(err: { errMsg?: string }) {
        reject(new Error('wx.login failed: ' + (err && err.errMsg ? err.errMsg : 'unknown')));
      },
    });
  });
}

async function performLogin(): Promise<AuthSnapshot> {
  const code = await wxLogin();
  const payload = await rawRequest<LoginResponsePayload>(LOGIN_PATH, {
    method: 'POST',
    data: { code },
  });
  const snapshot = buildSnapshot(payload);
  authStore.replaceState(snapshot, false);
  writeCachedAuth(snapshot);
  logger.info('login success', { auth_status: snapshot.auth_status });
  return snapshot;
}

async function runLoginChain(): Promise<AuthSnapshot> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt += 1) {
    try {
      const snapshot = await performLogin();
      retryCancelled = false;
      return snapshot;
    } catch (error) {
      lastError = error;
      logger.warn('login attempt failed', { attempt, error: String(error) });
      if (retryCancelled) break;
      if (attempt < RETRY_DELAYS.length) {
        await delay(RETRY_DELAYS[attempt]);
        if (retryCancelled) break;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('login failed');
}

function startSingleFlight(): Promise<AuthSnapshot> {
  if (loginPromise) return loginPromise;
  retryCancelled = false;
  loginPromise = runLoginChain().finally(() => {
    loginPromise = null;
  });
  return loginPromise;
}

export function login(): Promise<AuthSnapshot> {
  if (authStore.hasState()) {
    return Promise.resolve(authStore.getState());
  }
  return startSingleFlight();
}

export function relogin(): Promise<AuthSnapshot> {
  return startSingleFlight();
}

export function getAuth(): AuthSnapshot {
  if (authStore.hasState()) return authStore.getState();
  const cached = readCachedAuth();
  return cached || emptySnapshot();
}

export function onAuthChanged(listener: (snapshot: AuthSnapshot) => void): () => void {
  return authStore.subscribe(listener);
}

export async function refreshAuthState(): Promise<AuthSnapshot> {
  const payload = await rawRequest<LoginResponsePayload>(ME_PATH, { method: 'GET' });
  const current = getAuth();
  const snapshot: AuthSnapshot = {
    token: current.token,
    expires_at: current.expires_at,
    auth_status: normalizeStatus(payload && payload.auth_status),
    enterprise_role: payload && payload.enterprise_role ? payload.enterprise_role : current.enterprise_role,
  };
  authStore.replaceState(snapshot, true);
  writeCachedAuth(snapshot);
  logger.info('auth state refreshed', { auth_status: snapshot.auth_status });
  return snapshot;
}

export function getCurrentPagePath(): string {
  const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  const page = pages.length ? pages[pages.length - 1] : null;
  if (!page || !page.route) return DEFAULT_HOME_PAGE;
  const query = page.options && Object.keys(page.options).length ? page.options : null;
  if (!query) return '/' + page.route;
  const search = Object.keys(query)
    .map((key) => key + '=' + String((query as Record<string, unknown>)[key]))
    .join('&');
  return '/' + page.route + '?' + search;
}

const FALLBACK_PAGE = DEFAULT_HOME_PAGE;

export function isInternalRedirect(target: string): boolean {
  if (typeof target !== 'string' || target.length === 0) return false;
  if (!target.startsWith('/')) return false;
  if (target.startsWith('//')) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(target)) return false;
  if (target.includes('\\')) return false;
  return ALLOWED_REDIRECT_PREFIXES.some((prefix) => target.startsWith(prefix));
}

export function buildAuthRedirectUrl(redirect?: string): string {
  const candidate = redirect || getCurrentPagePath();
  const target = isInternalRedirect(candidate) ? candidate : FALLBACK_PAGE;
  return AUTH_PAGE_PATH + '?redirect=' + encodeURIComponent(target);
}

function showModal(content: string): Promise<void> {
  return new Promise((resolve) => {
    wx.showModal({
      title: '提示',
      content,
      showCancel: false,
      success() { resolve(); },
      fail() { resolve(); },
    });
  });
}

export async function ensureVerified(redirect?: string): Promise<boolean> {
  const current = getAuth();
  if (current.auth_status === 'verified') return true;
  if (current.auth_status === 'pending') {
    await showModal('认证审核中，请耐心等待');
    return false;
  }
  await showModal('该功能仅对认证会员开放');
  const url = buildAuthRedirectUrl(redirect);
  wx.navigateTo({ url });
  return false;
}
