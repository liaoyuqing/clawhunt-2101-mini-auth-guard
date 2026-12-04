export interface AuthState { token: string; expires_at: number; auth_status: string; enterprise_role: string }
export const AUTH_KEY = 'auth';
export const EMPTY: AuthState = { token: '', expires_at: 0, auth_status: 'unauthenticated', enterprise_role: '' };
export const authStore: { auth: AuthState } = { auth: { ...EMPTY } };
export function writeAuth(s: AuthState): void { authStore.auth = s; }
