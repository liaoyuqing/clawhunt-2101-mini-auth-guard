import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { login, ensureVerified, buildAuthRedirectUrl, isInternalRedirect, resetAuthForTest } from '../src/auth';
const g: any = globalThis, dec = (u: string) => decodeURIComponent(u.split('redirect=')[1]);
let store: any;
function stub() {
  store = {};
  g.wx = { getStorageSync: (k: string) => store[k], setStorageSync: (k: string, v: any) => { store[k] = v; },
    showModal: jest.fn((o: any) => o.success && o.success({})), navigateTo: jest.fn() };
  g.getCurrentPages = () => [];
  return g.wx;
}
const failReq = (wx: any) => { wx.login = jest.fn((o: any) => o.success({ code: 'c1' })); wx.request = jest.fn((o: any) => o.fail({ errMsg: 'down' })); };
beforeEach(() => { resetAuthForTest(); stub(); });
describe('AC1 单飞', () => {
  it('5 并发 login 只调 wx.login 1 次', async () => {
    const wx: any = stub(); wx.login = jest.fn((o: any) => o.success({ code: 'c1' }));
    wx.request = jest.fn((o: any) => o.success({ statusCode: 200, data: { token: 't1', auth_status: 'verified' } }));
    const r = await Promise.all([login(), login(), login(), login(), login()]);
    expect(wx.login).toHaveBeenCalledTimes(1); expect(r.every((x: any) => x === r[0])).toBe(true);
  });
});
describe('AC2 pending', () => {
  it('false、不跳转、提示审核中', async () => {
    const wx: any = stub(); store.auth = { token: 't', expires_at: Date.now() + 3.6e6, auth_status: 'pending' };
    expect(await ensureVerified()).toBe(false);
    expect(wx.navigateTo).toHaveBeenCalledTimes(0);
    expect(wx.showModal).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('审核中') }));
  });
});
describe('AC3 unverified 跳转', () => {
  it('redirect 解码后严格相等', async () => {
    const wx: any = stub(); store.auth = { token: 't', expires_at: Date.now() + 3.6e6, auth_status: 'unverified' };
    g.getCurrentPages = () => [{ route: 'pages/resource/index', options: { rt: 'have', rc: 'cat01' } }];
    await ensureVerified();
    expect(dec(wx.navigateTo.mock.calls[0][0].url)).toBe('/pages/resource/index?rt=have&rc=cat01');
  });
  it('非法 redirect 回落首页，合法保留', () => {
    stub();
    ['https://evil.example', '//evil.example', 'javascript:alert(1)', '/other/x', '/pages\\evil'].forEach((b) => { expect(dec(buildAuthRedirectUrl(b))).toBe('/pages/index/index'); });
    expect(isInternalRedirect('/pages/resource/index?rt=have')).toBe(true);
    expect(dec(buildAuthRedirectUrl('/pages/resource/index?rt=have&rc=cat01'))).toBe('/pages/resource/index?rt=have&rc=cat01');
  });
});
describe('AC4 重试', () => {
  it('失败后 3s、再 10s 各重试一次', async () => {
    const wx: any = stub(); jest.useFakeTimers(); failReq(wx);
    const done = login().catch((e: any) => e);
    for (const [ms, n] of [[0,1],[2999,1],[1,2],[9999,2],[1,3],[60000,3]]) {
      await jest.advanceTimersByTimeAsync(ms as number); expect(wx.login).toHaveBeenCalledTimes(n as number);
    }
    await done; jest.useRealTimers();
  });
});
