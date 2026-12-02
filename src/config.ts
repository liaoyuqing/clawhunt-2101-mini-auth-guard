function env(name: string): string {
  if (typeof process !== 'undefined' && process.env && process.env[name]) {
    return process.env[name] as string;
  }
  return '';
}

export const BASE_URL = env('MINI_API_BASE_URL');
export const LOGIN_PATH = '/api/mini/auth/login';
export const ME_PATH = '/api/mini/me';
export const AUTH_STORAGE_KEY = 'auth';
export const AUTH_PAGE_PATH = '/pkg-member/auth/index';
export const DEFAULT_HOME_PAGE = '/pages/index/index';
export const ALLOWED_REDIRECT_PREFIXES: readonly string[] = ['/pages/', '/pkg-member/'];
export const PRE_EXPIRE_MS = 600000;
export const RETRY_DELAYS: readonly number[] = [3000, 10000];
