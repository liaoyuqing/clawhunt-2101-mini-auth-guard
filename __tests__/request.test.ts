import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { login, resetAuthForTest } from '../services/auth';
import { request } from '../services/request';
import { LOGIN_API } from '../src/config';
const g: any = globalThis;
const future = () => Date.now() + 3600000;
let store: any, calls: any[], loginN = 0;
function stub(): any {
  store = {}; calls = []; loginN = 0;
  const wx: any = {
    getStorageSync: (k: string) => store[k],
    setStorageSync: (k: string, v: any) => { store[k] = v; },
    removeStorageSync: (k: string) => { delete store[k]; },
    showModal: jest.fn(),
    navigateTo: jest.fn(),
    login: jest.fn((o: any) => { loginN += 1; o.success({ code: 'c' + loginN }); }),
    request: jest.fn((o: any) => {
      if (o.url === LOGIN_API) return o.success({ statusCode: 200, data: { token: 't' + loginN, expires_at: future(), auth_status: 'verified', enterprise_role: 'admin' } });
      calls.push(o);
      const guarded = o.url !== '/api/mini/public';
      const ok = !guarded || o.header.Authorization !== 'Bearer old';
      o.success({ statusCode: ok ? 200 : 401, data: { ok } });
    }),
  };
  g.wx = wx; g.getCurrentPages = () => [];
  return wx;
}
const seed = (s: any): void => { store.auth = s; };
const flush = async (n = 40): Promise<void> => { for (let i = 0; i < n; i += 1) await Promise.resolve(); };
beforeEach(() => { resetAuthForTest(); jest.useRealTimers(); stub(); });
describe('请求层 401 与提前续期', () => {
  it('401 后 relogin 拿到新令牌并以新令牌重放一次', async () => {
    const wx = stub();
    seed({ token: 'old', expires_at: future(), auth_status: 'verified', enterprise_role: 'admin' });
    const r = await request({ url: '/api/mini/orders', method: 'GET' });
    expect(r.statusCode).toBe(200);
    expect(wx.login).toHaveBeenCalledTimes(1);
    expect(calls.length).toBe(2);
    expect(calls[0].header.Authorization).toBe('Bearer old');
    expect(calls[1].header.Authorization).toBe('Bearer t1');
    expect(store.auth.token).toBe('t1');
  });
  it('两个请求同时收到 401 时只登录一次', async () => {
    const wx = stub();
    seed({ token: 'old', expires_at: future(), auth_status: 'verified', enterprise_role: 'admin' });
    const rs = await Promise.all([request({ url: '/api/mini/a' }), request({ url: '/api/mini/b' })]);
    expect(rs[0].statusCode).toBe(200);
    expect(rs[1].statusCode).toBe(200);
    expect(wx.login).toHaveBeenCalledTimes(1);
    expect(calls[calls.length - 1].header.Authorization).toBe('Bearer t1');
  });
  it('重放仍 401 时抛出，不无限重试', async () => {
    const wx = stub();
    seed({ token: 'old', expires_at: future(), auth_status: 'verified', enterprise_role: 'admin' });
    wx.request = jest.fn((o: any) => {
      if (o.url === LOGIN_API) return o.success({ statusCode: 200, data: { token: 't1', expires_at: future(), auth_status: 'verified', enterprise_role: 'admin' } });
      calls.push(o);
      o.success({ statusCode: 401, data: {} });
    });
    await expect(request({ url: '/api/mini/orders' })).rejects.toThrow('401 after relogin');
    expect(wx.login).toHaveBeenCalledTimes(1);
    expect(calls.length).toBe(2);
  });
  it('jest.useFakeTimers() 下 5 并发 login 与 401 重放仍绿', async () => {
    jest.useFakeTimers({ legacyFakeTimers: true });
    try {
      const wx = stub();
      seed({ token: 'old', expires_at: Date.now() + 590000, auth_status: 'verified', enterprise_role: 'admin' });
      const ps = [login(), login(), login(), login(), login()];
      expect(ps.every((p: any) => p === ps[0])).toBe(true);
      jest.advanceTimersByTime(0);
      const rs = await Promise.all(ps);
      expect(wx.login).toHaveBeenCalledTimes(1);
      expect(rs.every((x: any) => x.token === 't1')).toBe(true);
      resetAuthForTest();
      loginN = 0;
      seed({ token: 'old', expires_at: future(), auth_status: 'verified', enterprise_role: 'admin' });
      const r = await request({ url: '/api/mini/orders', method: 'GET', data: { id: 1 } });
      expect(r.statusCode).toBe(200);
      expect(wx.login).toHaveBeenCalledTimes(2);
      expect(calls[0].header.Authorization).toBe('Bearer old');
      expect(calls[1].header.Authorization).toBe('Bearer t1');
      jest.advanceTimersByTime(0);
      expect(wx.login).toHaveBeenCalledTimes(2);
    } finally { jest.useRealTimers(); }
  });
  it('重放仍 401 只抛错，不调用 console.warn，错误信息不含 token', async () => {
    const wx = stub();
    seed({ token: 'old', expires_at: future(), auth_status: 'verified', enterprise_role: 'admin' });
    wx.request = jest.fn((o: any) => {
      if (o.url === LOGIN_API) return o.success({ statusCode: 200, data: { token: 't1', expires_at: future(), auth_status: 'verified', enterprise_role: 'admin' } });
      calls.push(o);
      o.success({ statusCode: 401, data: {} });
    });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    let err: any;
    try { await request({ url: '/api/mini/orders' }); } catch (e) { err = e; }
    expect(err && err.message).toBe('401 after relogin');
    expect(String(err.message)).not.toContain('t1');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
  it('续期失败时保留旧令牌，本次请求按旧状态发出', async () => {
    jest.useFakeTimers({ legacyFakeTimers: true });
    try {
      const wx = stub();
      wx.login = jest.fn((o: any) => o.fail({ errMsg: 'down' }));
      seed({ token: 'old', expires_at: Date.now() + 590000, auth_status: 'verified', enterprise_role: 'admin' });
      let out: any = null;
      const p = request({ url: '/api/mini/public' }).then((r: any) => { out = r; });
      await flush();
      jest.advanceTimersByTime(3000);
      await flush();
      jest.advanceTimersByTime(10000);
      await flush();
      await p;
      expect(out.statusCode).toBe(200);
      expect(wx.login).toHaveBeenCalledTimes(3);
      expect(calls[0].header.Authorization).toBe('Bearer old');
      expect(store.auth.token).toBe('old');
    } finally { jest.useRealTimers(); }
  });
});