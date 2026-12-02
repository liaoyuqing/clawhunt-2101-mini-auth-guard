export type AuthStatus = 'verified' | 'pending' | 'unverified' | 'none';

export interface AuthSnapshot {
  token: string;
  expires_at: number;
  auth_status: AuthStatus;
  enterprise_role: string;
}

export interface LoginResponsePayload {
  token?: string;
  expires_at?: number;
  expires_in?: number;
  auth_status?: AuthStatus;
  enterprise_role?: string;
}

export function emptySnapshot(): AuthSnapshot {
  return { token: '', expires_at: 0, auth_status: 'none', enterprise_role: '' };
}
