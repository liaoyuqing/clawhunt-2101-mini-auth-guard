import { ALLOWED_REDIRECT_PREFIXES, DEFAULT_HOME_PAGE, RETRY_DELAYS } from './config';
declare const wx: any, getCurrentPages: any;
const PAGE = '/pkg-member/auth/index', KEY = 'auth', DEF: any = { token: '', expires_at: 0, auth_status: 'none', enterprise_role: '' };
let state: any = null, flight: Promise<any> | null = null, cancelled = false;
let pend: Array<{ t: any; reject: (e: Error) => void }> = [];
const pr = (fn: (ok: (v: any) => void, no: (e: any) => void) => void) => new Promise<any>((ok: any, no: any) => fn(ok, no));
export function getAuth(): any { if (state) return state; const c = wx.getStorageSync(KEY); return c && c.token ? (state = c) : { ...DEF }; }

export function stopRetryTimers(): void { cancelled = true; pend.forEach((x) => { clearTimeout(x.t); x.reject(new Error('cancelled')); }); pend = []; }
async function doLogin(): Promise<any> {
  const code = await pr((ok, no) => wx.login({ success: (r: any) => ok(r.code), fail: no }));
  const d = await pr((ok, no) => wx.request({ url: '/api/mini/auth/login', method: 'POST', data: { code }, success: (r: any) => (r.statusCode < 300 ? ok(r.data) : no(new Error('http'))), fail: no }));
  state = { ...DEF, ...d }; wx.setStorageSync(KEY, state); return state;
}
async function chain(): Promise<any> {
  let last: unknown = null;
  for (let i = 0; i <= RETRY_DELAYS.length; i += 1) {
    try { const s = await doLogin(); cancelled = false; return s; }
    catch (e) { last = e; if (cancelled) break; if (i < RETRY_DELAYS.length) await wait(RETRY_DELAYS[i]); if (cancelled) break; }
  }
  throw last;
}
function wait(ms: number): Promise<void> {
  return new Promise<void>((res, rej) => { const t = setTimeout(() => { pend = pend.filter((x) => x.t !== t); res(); }, ms); pend.push({ t, reject: rej }); });
}
function single(): Promise<any> { if (flight) return flight; cancelled = false; flight = chain().finally(() => { flight = null; }); return flight; }
export function login(): Promise<any> { const c = getAuth(); return c.token ? Promise.resolve(c) : single(); }
export function relogin(): Promise<any> { return single(); }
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
export function buildAuthRedirectUrl(redirect?: string): string { const c = redirect || currentPath(); return PAGE + '?redirect=' + encodeURIComponent(isInternalRedirect(c) ? c : DEFAULT_HOME_PAGE); }
export async function ensureVerified(redirect?: string): Promise<boolean> {
  const a = getAuth();
  if (a.auth_status === 'verified') return true;
  const msg = a.auth_status === 'pending' ? '审核中，请耐心等待' : '仅认证会员开放';
  await pr((ok) => wx.showModal({ title: '提示', content: msg, showCancel: false, success: () => ok(0), fail: () => ok(0) }));
  if (a.auth_status !== 'pending') wx.navigateTo({ url: buildAuthRedirectUrl(redirect) });
  return false;
}
export function resetAuthForTest(): void { state = null; flight = null; cancelled = false; pend = []; }