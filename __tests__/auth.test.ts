import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { login, relogin, ensureFresh, ensureVerified, refreshAuthState, subscribeAuth, buildAuthRedirectUrl, isInternalRedirect, resetAuthForTest, appOnLaunch, getAuth } from '../services/auth';
import { LOGIN_API, REFRESH_API } from '../src/config';
import { authStore } from '../store/auth';
const g: any = globalThis, dec = (u: string) => decodeURIComponent(u.split('redirect=')[1]), future = () => Date.now() + 3600000;
let store: any, server: any, confirmOk: boolean;
function stub(loginOk = true): any {
  store = {}; server = { auth_status: 'verified' }; confirmOk = true;
  const wx: any = {
    getStorageSync: (k: string) => store[k],
    setStorageSync: (k: string, v: any) => { store[k] = v; },
    removeStorageSync: (k: string) => { delete store[k]; },
    showModal: jest.fn((o: any) => o.success && o.success({ confirm: confirmOk })),
    navigateTo: jest.fn(),
  };
  wx.login = jest.fn((o: any) => o.success({ code: 'c1' }));
  wx.request = jest.fn((o: any) => {
    if (o.url === LOGIN_API) return loginOk ? o.success({ statusCode: 200, data: { token: 't1', expires_at: future(), auth_status: 'verified', enterprise_role: 'admin' } }) : o.fail({ errMsg: 'down' });
    if (o.url === REFRESH_API) return o.success({ statusCode: 200, data: { ...server } });
    return o.fail({ errMsg: 'unknown' });
  });
  g.wx = wx; g.getCurrentPages = () => []; return wx;
}
const seed = (s: any): void => { store.auth = s; };
beforeEach(() => { resetAuthForTest(); jest.useRealTimers(); stub(); });
describe('AC1 单飞', () => {
  it('5 并发 login 只调 wx.login 1 次', async () => {
    const wx = g.wx, r = await Promise.all([login(), login(), login(), login(), login()]);
    expect(wx.login).toHaveBeenCalledTimes(1);
    expect(r.every((x: any) => x === r[0])).toBe(true);
  });
  it('5 并发共享同一 Promise，微任务清理后仍同一对象且不重复登录', async () => {
    const wx = g.wx;
    const ps = [login(), login(), login(), login(), login()];
    expect(ps.every((p: any) => p === ps[0])).toBe(true);
    expect(wx.login).toHaveBeenCalledTimes(1);
    const r = await Promise.all(ps);
    await Promise.resolve(); // flight 在 settle 的微任务里清理，不依赖定时器
    expect(r.every((x: any) => x === r[0])).toBe(true);
    const again = await login();
    expect(wx.login).toHaveBeenCalledTimes(1); // 窗口关闭后按缓存返回，未重复 wx.login
    expect(again).toBe(r[0]);
  });
  it('挂起 flight 期间 advanceTimers 不影响单飞，仍只 1 次 wx.login', async () => {
    jest.useFakeTimers({ legacyFakeTimers: true });
    const wx = g.wx;
    let release: any;
    wx.login = jest.fn((o: any) => { release = () => o.success({ code: 'c1' }); });
    const p1 = login();
    jest.advanceTimersByTime(0);
    const p2 = login();
    expect(p2).toBe(p1);
    expect(wx.login).toHaveBeenCalledTimes(1);
    release();
    const [a, b] = await Promise.all([p1, p2]);
    expect(a).toBe(b);
    expect(a.token).toBe('t1');
    expect(wx.login).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });
  it('jest.useFakeTimers() 下 5 并发 login 仍只 1 次 wx.login', async () => {
    jest.useFakeTimers({ legacyFakeTimers: true });
    try {
      const wx = g.wx;
      const ps = [login(), login(), login(), login(), login()];
      expect(wx.login).toHaveBeenCalledTimes(1);
      jest.advanceTimersByTime(0);
      const r = await Promise.all(ps);
      expect(r.every((x: any) => x === r[0])).toBe(true);
      expect(wx.login).toHaveBeenCalledTimes(1);
    } finally { jest.useRealTimers(); }
  });
});
describe('AC2 pending 守卫生成', () => {
  it('返回 false、不跳转、文案「认证审核中，请耐心等待」', async () => {
    const wx = g.wx; seed({ token: 't', expires_at: future(), auth_status: 'pending' });
    expect(await ensureVerified()).toBe(false);
    expect(wx.navigateTo).toHaveBeenCalledTimes(0);
    expect(wx.showModal).toHaveBeenCalledWith(expect.objectContaining({ content: '认证审核中，请耐心等待' }));
  });
});
describe('AC3 unverified 跳转与文案', () => {
  it('确认后跳转，redirect 解码严格相等，文案「该功能仅对认证会员开放」', async () => {
    const wx = g.wx; seed({ token: 't', expires_at: future(), auth_status: 'unverified' });
    g.getCurrentPages = () => [{ route: 'pages/resource/index', options: { rt: 'have', rc: 'cat01' } }];
    await ensureVerified();
    expect(wx.showModal).toHaveBeenCalledWith(expect.objectContaining({ content: '该功能仅对认证会员开放' }));
    expect(dec(wx.navigateTo.mock.calls[0][0].url)).toBe('/pages/resource/index?rt=have&rc=cat01');
  });
  it('点取消不跳转', async () => {
    const wx = g.wx; confirmOk = false; seed({ token: 't', expires_at: future(), auth_status: 'none' });
    await ensureVerified(); expect(wx.navigateTo).toHaveBeenCalledTimes(0);
  });
  it('取消后 ensureVerified() 返回 false 且受保护动作不执行', async () => {
    const wx = g.wx; confirmOk = false;
    seed({ token: 't', expires_at: future(), auth_status: 'unverified' });
    let protectedCalls = 0;
    const ok = await ensureVerified();
    if (ok) protectedCalls += 1;
    expect(ok).toBe(false);
    expect(protectedCalls).toBe(0);
    expect(wx.navigateTo).toHaveBeenCalledTimes(0);
  });
  it('弹窗失败不跳转', async () => {
    const wx = g.wx; wx.showModal = jest.fn((o: any) => o.fail && o.fail({ errMsg: 'x' }));
    seed({ token: 't', expires_at: future(), auth_status: 'unverified' });
    await ensureVerified(); expect(wx.navigateTo).toHaveBeenCalledTimes(0);
  });
  it('弹窗失败后 ensureVerified() 返回 false 且受保护动作不执行', async () => {
    const wx = g.wx; wx.showModal = jest.fn((o: any) => o.fail && o.fail({ errMsg: 'x' }));
    seed({ token: 't', expires_at: future(), auth_status: 'unverified' });
    let protectedCalls = 0;
    const ok = await ensureVerified();
    if (ok) protectedCalls += 1;
    expect(ok).toBe(false);
    expect(protectedCalls).toBe(0);
  });
  it('外部传入含 ? 的 redirect 回落首页（防二次 query 注入）', async () => {
    const wx = g.wx; seed({ token: 't', expires_at: future(), auth_status: 'unverified' });
    await ensureVerified('/pages/auth?redirect=evil');
    expect(dec(wx.navigateTo.mock.calls[0][0].url)).toBe('/pages/index/index');
    expect(wx.navigateTo.mock.calls[0][0].url.includes('evil')).toBe(false);
  });
  it('外部传入外链 redirect 回落首页', async () => {
    const wx = g.wx; seed({ token: 't', expires_at: future(), auth_status: 'none' });
    await ensureVerified('https://evil.example/x');
    expect(dec(wx.navigateTo.mock.calls[0][0].url)).toBe('/pages/index/index');
  });
  it('外部传入合法内部路径则保留并编码', async () => {
    const wx = g.wx; seed({ token: 't', expires_at: future(), auth_status: 'unverified' });
    await ensureVerified('/pages/ok');
    expect(dec(wx.navigateTo.mock.calls[0][0].url)).toBe('/pages/ok');
  });
  it('非法 redirect 回落首页', () => {
    ['https://evil.example', '//evil.example', 'javascript:alert(1)', '/other/x', '/pages\\evil'].forEach((b) => expect(dec(buildAuthRedirectUrl(b))).toBe('/pages/index/index'));
    expect(isInternalRedirect('/pages/resource/index?rt=have')).toBe(true);
  });
});
describe('AC4 重试 3s/10s', () => {
  it('失败后 3s、再 10s 各重试一次', async () => {
    jest.useFakeTimers({ legacyFakeTimers: true });
    const flush = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };
    const wx = stub(false), done = login().catch(() => 'err'), marks: [number, number][] = [[0, 1], [3000, 2], [10000, 3]];
    for (const [ms, n] of marks) { jest.advanceTimersByTime(ms); await flush(); expect(wx.login).toHaveBeenCalledTimes(n); }
    expect(await done).toBe('err'); jest.useRealTimers();
  });
});
describe('AC5/A/B/C relogin 与过期令牌', () => {
  it('401 后 relogin 拿到新令牌', async () => {
    const wx = g.wx; seed({ token: 'old', expires_at: future(), auth_status: 'verified' });
    const s = await relogin();
    expect(s.token).toBe('t1'); expect(wx.login).toHaveBeenCalledTimes(1);
    expect(store.auth.token).toBe('t1');
  });
  it('并发 relogin 只登录一次', async () => {
    const wx = g.wx; seed({ token: 'old', expires_at: future(), auth_status: 'verified' });
    const r = await Promise.all([relogin(), relogin(), relogin()]);
    expect(wx.login).toHaveBeenCalledTimes(1);
    expect(r.every((x: any) => x.token === 't1')).toBe(true);
  });
  it('登录完成后 flight 在微任务内清空，再 relogin 重新登录', async () => {
    const wx = g.wx; seed({ token: 'old', expires_at: future(), auth_status: 'verified' });
    await relogin(); expect(wx.login).toHaveBeenCalledTimes(1);
    await relogin(); expect(wx.login).toHaveBeenCalledTimes(2);
  });
  it('令牌已过期时 login() 不返回旧令牌', async () => {
    seed({ token: 'old', expires_at: Date.now() - 1000, auth_status: 'verified' });
    const s = await login(); expect(s.token).toBe('t1');
  });
  it('剩余不足 10 分钟时 ensureFresh 等到续期完成返回新令牌', async () => {
    seed({ token: 'old', expires_at: Date.now() + 590000, auth_status: 'verified' });
    const s = await ensureFresh(); expect(s.token).toBe('t1');
  });
  it('剩余 590000ms 时 login() 先续期并返回新令牌', async () => {
    const wx = g.wx; seed({ token: 'old', expires_at: Date.now() + 590000, auth_status: 'verified' });
    const s = await login(); expect(s.token).toBe('t1');
    expect(wx.login).toHaveBeenCalledTimes(1);
  });
  it('续期失败时 login() 返回旧 token 且不抛', async () => {
    jest.useFakeTimers({ legacyFakeTimers: true });
    try {
      const wx = g.wx;
      wx.login = jest.fn((o: any) => o.fail({ errMsg: 'down' }));
      seed({ token: 'old', expires_at: Date.now() + 590000, auth_status: 'verified' });
      const p = login();
      const flush = async (): Promise<void> => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };
      await flush(); jest.advanceTimersByTime(3000); await flush(); jest.advanceTimersByTime(10000); await flush();
      const s = await p;
      expect(s.token).toBe('old'); expect(store.auth.token).toBe('old'); expect(wx.login).toHaveBeenCalledTimes(3);
    } finally { jest.useRealTimers(); }
  });
});
describe('AC6/D refreshAuthState 重新拉取', () => {
  it('服务端 pending→verified 后订阅者收到 verified', async () => {
    seed({ token: 't', expires_at: future(), auth_status: 'pending' });
    let seen = '';
    subscribeAuth((s) => { seen = s.auth_status; });
    server = { token: 't', expires_at: future(), auth_status: 'verified', enterprise_role: 'admin' };
    const s = await refreshAuthState();
    expect(s.auth_status).toBe('verified');
    expect(seen).toBe('verified');
    expect(store.auth.auth_status).toBe('verified');
    expect(authStore.auth.auth_status).toBe('verified');
  });
});
describe('缓存 TTL', () => {
  it('预置过期缓存：读取后删除存储、返回 unauthenticated、不发请求', () => {
    const wx = g.wx;
    seed({ token: 'old', expires_at: Date.now() - 1000, auth_status: 'verified', enterprise_role: 'admin' });
    const s = getAuth();
    expect(s.auth_status).toBe('unauthenticated');
    expect(s.token).toBe('');
    expect(store.auth).toBeUndefined();
    expect(authStore.auth.auth_status).toBe('unauthenticated');
    expect(wx.login).toHaveBeenCalledTimes(0);
    expect(wx.request).toHaveBeenCalledTimes(0);
  });
  it('未过期缓存仍正常复用，不删除、不发请求', () => {
    const wx = g.wx;
    const cached = { token: 'old', expires_at: future(), auth_status: 'verified', enterprise_role: 'admin' };
    seed(cached);
    const s = getAuth();
    expect(s).toBe(cached);
    expect(store.auth).toBe(cached);
    expect(wx.login).toHaveBeenCalledTimes(0);
    expect(wx.request).toHaveBeenCalledTimes(0);
  });
});
describe('appOnLaunch 日志脱敏', () => {
  it('登录失败只输出字符串错误码，不打印原始错误对象或 token', async () => {
    jest.useFakeTimers({ legacyFakeTimers: true });
    const wx = g.wx;
    wx.login = jest.fn((o: any) => o.fail({ code: 'E_LOGIN', message: 'boom token t1' }));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const flush = async (): Promise<void> => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };
    appOnLaunch();
    jest.advanceTimersByTime(0); await flush();
    jest.advanceTimersByTime(3000); await flush();
    jest.advanceTimersByTime(10000); await flush();
    expect(warn).toHaveBeenCalled();
    const args = warn.mock.calls[0] as unknown as any[];
    expect(args.every((x) => typeof x === 'string')).toBe(true);
    expect(args.join(' ')).not.toMatch(/t1|boom|Bearer/);
    warn.mockRestore();
    jest.useRealTimers();
  });
});
