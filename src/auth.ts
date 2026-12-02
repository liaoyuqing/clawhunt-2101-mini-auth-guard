import { ALLOWED_REDIRECT_PREFIXES as P, DEFAULT_HOME_PAGE as HOME, RETRY_DELAYS as R, PRE_EXPIRE_MS as PRE } from './config';
const W = (): any => (globalThis as any).wx;
const GP = (): any[] => { const f = (globalThis as any).getCurrentPages; return typeof f === 'function' ? f() : []; };
export interface AuthState { token: string; expires_at: number; auth_status: string; enterprise_role: string }
const PAGE = '/pkg-member/auth/index', KEY = 'auth';
const DEF: AuthState = { token: '', expires_at: 0, auth_status: 'none', enterprise_role: '' };
let st: AuthState | null = null;
let fl: Promise<AuthState> | null = null;
let drop = false;
let cool = 0;
let timers: { t: any; rej: (e: any) => void }[] = [];
let subs: ((s: AuthState) => void)[] = [];
const pr = (fn: any) => new Promise<any>((ok, no) => fn(ok, no));
const pick = (r: any): AuthState => ({ token: String(r && r.token ? r.token : ''), expires_at: Number(r && r.expires_at ? r.expires_at : 0), auth_status: String(r && r.auth_status ? r.auth_status : 'none'), enterprise_role: String(r && r.enterprise_role ? r.enterprise_role : '') });
export const getAuth = (): AuthState => { if (st) return st; const c = W().getStorageSync(KEY); return c && c.token ? (st = c) : { ...DEF }; };
export const onAuthChanged = (fn: (s: AuthState) => void): void => { subs.push(fn); };
const stale = (a: AuthState): boolean => !!a.token && a.expires_at - Date.now() < PRE;
export const cancelLogin = (): void => { drop = true; timers.forEach((x) => { clearTimeout(x.t); x.rej(new Error('cancelled')); }); timers = []; };
const wait = (ms: number): Promise<void> => new Promise<void>((res, rej) => { const t = setTimeout(() => { timers = timers.filter((x) => x.t !== t); res(); }, ms); timers.push({ t, rej }); });
async function doLogin(): Promise<AuthState> {
  const code = await pr((ok: any, no: any) => W().login({ success: (r: any) => ok(r.code), fail: no }));
  const d = await pr((ok: any, no: any) => W().request({ url: '/api/mini/auth/login', method: 'POST', data: { code }, success: (r: any) => (r.statusCode < 300 ? ok(r.data) : no(new Error('http'))), fail: no }));
  const s: AuthState = pick(d); st = s; W().setStorageSync(KEY, s); subs.forEach((fn) => fn(s)); return s;
}
async function chain(): Promise<AuthState> {
  let last: unknown = null;
  for (let i = 0; i <= R.length; i += 1) {
    try { const s = await doLogin(); drop = false; return s; }
    catch (e) { last = e; if (drop) break; if (i < R.length) await wait(R[i]); if (drop) break; }
  }
  throw last;
}
const single = (): Promise<AuthState> => { if (fl) return fl; drop = false; fl = chain().finally(() => { fl = null; }); return fl; };
export function login(): Promise<AuthState> { const c = getAuth(); if (c.token) { if (stale(c)) single().catch(() => undefined); return Promise.resolve(c); } return single(); }
export async function refreshAuthState(): Promise<AuthState> { st = null; const s = getAuth(); subs.forEach((fn) => fn(s)); return s; }
function currentPath(): string {
  const ps = GP();
  if (!ps.length) return HOME;
  const p = ps[ps.length - 1], q = p.options || {}, ks = Object.keys(q);
  return '/' + (p.route || '') + (ks.length ? '?' + ks.map((k) => k + '=' + q[k]).join('&') : '');
}
export function isInternalRedirect(target: string): boolean {
  if (typeof target !== 'string' || !target.length) return false;
  if (!target.startsWith('/') || target.startsWith('//')) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(target)) return false;
  if (target.includes('\\')) return false;
  return P.some((x) => target.startsWith(x));
}
export function buildAuthRedirectUrl(redirect?: string): string { const c = redirect || currentPath(); return PAGE + '?redirect=' + encodeURIComponent(isInternalRedirect(c) ? c : HOME); }
export async function ensureVerified(redirect?: string): Promise<boolean> {
  const a = getAuth();
  if (stale(a) && Date.now() >= cool) { try { await single(); } catch { cool = Date.now() + 60000; } }
  const b = getAuth();
  if (b.auth_status === 'verified') return true;
  const msg = b.auth_status === 'pending' ? '审核中，请耐心等待' : '仅认证会员开放';
  await pr((ok: any) => W().showModal({ title: '提示', content: msg, showCancel: false, success: () => ok(0), fail: () => ok(0) }));
  if (b.auth_status !== 'pending') W().navigateTo({ url: buildAuthRedirectUrl(redirect) });
  return false;
}
export function resetAuthForTest(): void { cancelLogin(); st = null; fl = null; subs = []; }