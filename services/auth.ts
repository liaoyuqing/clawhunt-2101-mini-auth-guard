import { ALLOWED_REDIRECT_PREFIXES, DEFAULT_HOME_PAGE, RETRY_DELAYS, PRE_EXPIRE_MS, AUTH_PAGE, LOGIN_API, REFRESH_API } from '../src/config';
import { AuthState, AUTH_KEY, EMPTY, authStore, writeAuth } from '../store/auth';
declare const wx: any, getCurrentPages: any, console: any;
let state: AuthState | null = null;
let flight: Promise<AuthState> | null = null;
let flightDone: boolean = true;
let cancelled: boolean = false;
let pend: { t: any; rej: (e: any) => void }[] = [];
let listeners: ((s: AuthState) => void)[] = [];
let renewFlight: Promise<AuthState> | null = null;
const pr = (fn: (ok: (v: any) => void, no: (e: any) => void) => void) => new Promise<any>((ok: any, no: any) => fn(ok, no));
function commit(s: AuthState): AuthState { state = s; writeAuth(s); wx.setStorageSync(AUTH_KEY, s); return s; }
export function getAuth(): AuthState { return readAuth(); }
export function subscribeAuth(fn: (s: AuthState) => void): void { listeners.push(fn); }
export function broadcastAuth(): void { const s = getAuth(); listeners.forEach((fn) => fn(s)); }
const needsRenew = (a: AuthState): boolean => !!a.token && a.expires_at - Date.now() < PRE_EXPIRE_MS;
export function cancelLogin(): void { cancelled = true; pend.forEach((x) => { clearTimeout(x.t); x.rej(new Error('cancelled')); }); pend = []; }
async function apiLogin(): Promise<AuthState> {
  const code = await pr((ok, no) => wx.login({ success: (r: any) => ok(r.code), fail: no }));
  const d = await pr((ok, no) => wx.request({ url: LOGIN_API, method: 'POST', data: { code }, success: (r: any) => (r.statusCode < 300 ? ok(r.data) : no(new Error('http'))), fail: no }));
  return commit({ ...EMPTY, ...d });
}
async function apiRefresh(): Promise<AuthState> {
  const t = getAuth().token;
  const d = await pr((ok, no) => wx.request({ url: REFRESH_API, method: 'GET', header: { Authorization: 'Bearer ' + t }, success: (r: any) => (r.statusCode < 300 ? ok(r.data) : no(new Error('http'))), fail: no }));
  return commit({ ...getAuth(), ...d });
}
function wait(ms: number): Promise<void> {
  return new Promise<void>((res, rej) => { const t = setTimeout(() => { pend = pend.filter((x) => x.t !== t); res(); }, ms); pend.push({ t, rej }); });
}
async function chain(): Promise<AuthState> {
  let last: unknown = null;
  for (let i = 0; i <= RETRY_DELAYS.length; i += 1) {
    try { const s = await apiLogin(); cancelled = false; return s; }
    catch (e) { last = e; if (cancelled) break; if (i < RETRY_DELAYS.length) await wait(RETRY_DELAYS[i]); if (cancelled) break; }
  }
  throw last;
}
function single(force = false): Promise<AuthState> {
  if (force && flightDone) flight = null;
  if (flight) return flight;
  cancelled = false;
  const p = chain();
  flight = p;
  flightDone = false;
  const clear = () => { if (flight === p) { flight = null; flightDone = true; } };
  // 在 Promise settle 的微任务里清理，不依赖 setTimeout，fake timers 下同样生效
  void p.finally(clear).catch(() => { /* 失败由原 Promise 继续向外传播 */ });
  return p;
}
async function renewForLogin(): Promise<AuthState> {
  try { return await ensureFresh(); } catch (e) { /* 续期失败保留旧 token，返回旧态 */ return getAuth(); }
}
function renewShared(): Promise<AuthState> {
  if (!renewFlight) {
    const p = renewForLogin();
    renewFlight = p;
    void p.finally(() => { if (renewFlight === p) renewFlight = null; }).catch(() => { /* 失败已转为旧态 */ });
  }
  return renewFlight;
}
export function login(): Promise<AuthState> {
  const c = getAuth();
  if (!c.token) return single();
  if (!needsRenew(c)) return Promise.resolve(c);
  return renewShared();
}
export async function relogin(): Promise<AuthState> { state = null; writeAuth({ ...EMPTY }); wx.removeStorageSync(AUTH_KEY); return single(true); }
export function ensureFresh(): Promise<AuthState> { const c = getAuth(); return needsRenew(c) ? single() : Promise.resolve(c); }
export async function refreshAuthState(): Promise<AuthState> { const s = await apiRefresh(); broadcastAuth(); return s; }
function currentPath(): string {
  const ps = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  if (!ps.length) return DEFAULT_HOME_PAGE;
  const p = ps[ps.length - 1], q = p.options || {}, ks = Object.keys(q);
  return '/' + (p.route || '') + (ks.length ? '?' + ks.map((k) => k + '=' + q[k]).join('&') : '');
}
export function isInternalRedirect(target: string): boolean {
  if (typeof target !== 'string' || !target.length) return false;
  if (!target.startsWith('/') || target.startsWith('//')) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(target)) return false;
  if (target.includes('\\')) return false;
  return ALLOWED_REDIRECT_PREFIXES.some((x) => target.startsWith(x));
}
export function buildAuthRedirectUrl(redirect?: string): string {
  const external = typeof redirect === 'string' && redirect.length > 0;
  const raw = external ? (redirect as string) : currentPath();
  const ok = isInternalRedirect(raw) && !(external && /[?#]/.test(raw));
  return AUTH_PAGE + '?redirect=' + encodeURIComponent(ok ? raw : DEFAULT_HOME_PAGE);
}
function confirm(txt: string): Promise<boolean> {
  return pr((ok) => wx.showModal({ title: '提示', content: txt, showCancel: true, confirmText: '去认证', cancelText: '取消', success: (r: any) => ok(!!r.confirm), fail: () => ok(false) }));
}
export async function ensureVerified(redirect?: string): Promise<boolean> {
  let a = getAuth();
  if (needsRenew(a)) { try { a = await single(); } catch (e) { /* 续期失败保留旧 token，仍按旧状态判定 */ } }
  if (a.auth_status === 'verified') return true;
  if (a.auth_status === 'pending') { await confirm('认证审核中，请耐心等待'); return false; }
  const go = await confirm('该功能仅对认证会员开放');
  if (go) wx.navigateTo({ url: buildAuthRedirectUrl(redirect) });
  return false;
}
function errorCode(e: unknown): string {
  const c = e && typeof e === 'object' ? (e as any).code : '';
  return typeof c === 'string' && c.length > 0 ? c.slice(0, 32) : 'unknown';
}
export function appOnLaunch(): void { login().catch((e) => console.warn('[auth] guest login failed', errorCode(e))); }
export function resetAuthForTest(): void { cancelLogin(); state = null; flight = null; flightDone = true; renewFlight = null; listeners = []; writeAuth({ ...EMPTY }); }
function readAuth(): AuthState {
  if (state) return state;
  const c = wx.getStorageSync(AUTH_KEY);
  if (!c || !c.token) return { ...EMPTY };
  if (!(c.expires_at > Date.now())) {
    state = null;
    writeAuth({ ...EMPTY });
    wx.removeStorageSync(AUTH_KEY);
    return { ...EMPTY };
  }
  state = c;
  return c;
}
