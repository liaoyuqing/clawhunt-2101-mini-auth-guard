import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { login, ensureVerified, buildAuthRedirectUrl, isInternalRedirect, refreshAuthState, onAuthChanged, resetAuthForTest } from '../src/auth';
const g: any = globalThis, dec = (u: string) => decodeURIComponent(u.split('redirect=')[1]), fut = () => Date.now() + 3600000;
let store: any;
function makeWx(ok = true) {
  store = {};
  const w: any = { getStorageSync: (k: string) => store[k], setStorageSync: (k: string, v: any) => { store[k] = v; }, showModal: jest.fn((o: any) => o.success && o.success({})), navigateTo: jest.fn() };
  w.login = jest.fn((o: any) => o.success({ code: 'c1' }));
  w.request = jest.fn((o: any) => (ok ? o.success({ statusCode: 200, data: { token: 't1', expires_at: fut(), auth_status: 'verified' } }) : o.fail({ errMsg: 'down' })));
  g.wx = w; g.getCurrentPages = () => []; return w;
}
const flush = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };
const set = (a: string, ms = 3600000) => { store.auth = { token: 't', expires_at: Date.now() + ms, auth_status: a }; };
beforeEach(() => { resetAuthForTest(); jest.useRealTimers(); makeWx(); });
describe('AC1 单飞', () => {
  it('AC1-1 5 并发只调 wx.login 1 次', async () => {
    const w = g.wx, r = await Promise.all([login(), login(), login(), login(), login()]);
    expect(w.login).toHaveBeenCalledTimes(1); expect(r.every((x) => x === r[0])).toBe(true);
  });
});
describe('AC2 pending', () => {
  it('AC2-1 false、不跳转、提示审核中', async () => {
    const w = g.wx; set('pending');
    expect(await ensureVerified()).toBe(false); expect(w.navigateTo).toHaveBeenCalledTimes(0);
    expect(w.showModal).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('审核中') }));
  });
});
describe('AC3 跳转', () => {
  it('AC3-1 解码后严格相等，非法回落首页', async () => {
    const w = g.wx; set('unverified');
    g.getCurrentPages = () => [{ route: 'pages/resource/index', options: { rt: 'have', rc: 'cat01' } }];
    await ensureVerified();
    expect(dec(w.navigateTo.mock.calls[0][0].url)).toBe('/pages/resource/index?rt=have&rc=cat01');
    ['https://evil.example', '//evil.example', 'javascript:alert(1)', '/other/x', '/pages\\evil'].forEach((b) => expect(dec(buildAuthRedirectUrl(b))).toBe('/pages/index/index'));
    expect(isInternalRedirect('/pages/resource/index?rt=have')).toBe(true);
  });
});
describe('AC4 重试', () => {
  it('AC4-1 失败后 3s、再 10s 各重试一次', async () => {
    jest.useFakeTimers({ legacyFakeTimers: true });
    const w = makeWx(false), done = login().catch(() => 'err'); // 登录与刷新都用失败桩
    await flush(); expect(w.login).toHaveBeenCalledTimes(1);
    for (const [ms, n] of [[3000, 2], [10000, 3]] as [number, number][]) {
      jest.advanceTimersByTime(ms); await flush(); expect(w.login).toHaveBeenCalledTimes(n);
    }
    expect(await done).toBe('err'); jest.useRealTimers();
  });
});
describe('AC5 提前续期', () => {
  it('AC5-1 剩余不足 10 分钟静默续期且只登录 1 次', async () => {
    const w = g.wx; set('verified', 590000);
    await Promise.all([login(), login(), login()]); await Promise.resolve();
    expect(w.login).toHaveBeenCalledTimes(1); expect(store.auth.token).toBe('t1');
  });
  it('AC5-2 登录桩返回失败时保留旧 token', async () => {
    makeWx(false); set('verified', 590000);
    expect((await login()).token).toBe('t');
  });
});
describe('AC6 广播', () => {
  it('AC6-1 登录成功与刷新各通知 1 次', async () => {
    set('pending');
    let n = 0, seen = '';
    onAuthChanged((s) => { n += 1; seen = s.auth_status; });
    set('verified'); await refreshAuthState();
    expect(n).toBe(1); expect(seen).toBe('verified');
  });
  it('AC6-2 无监听器不抛错', async () => { set('none'); await expect(refreshAuthState()).resolves.toEqual(store.auth); });
});