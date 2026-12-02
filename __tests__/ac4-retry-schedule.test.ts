import { login, relogin, stopRetryTimers, resetAuthForTest } from '../src/services/auth';
import { installWxMock, WxMock } from './helpers/wxMock';

let wx: WxMock;

function loginAlwaysFails() {
  wx.login.mockImplementation((opts: any) => opts.success({ code: 'code-x' }));
  wx.request.mockImplementation((opts: any) => opts.fail({ errMsg: 'network down' }));
}

function loginFailsThenSucceeds() {
  let calls = 0;
  wx.login.mockImplementation((opts: any) => opts.success({ code: 'code-x' }));
  wx.request.mockImplementation((opts: any) => {
    calls += 1;
    if (calls === 1) {
      opts.fail({ errMsg: 'network down' });
      return;
    }
    opts.success({ statusCode: 200, data: { token: 'token-ok', expires_at: Date.now() + 3600000, auth_status: 'verified', enterprise_role: 'member' } });
  });
}

beforeEach(() => {
  wx = installWxMock();
  resetAuthForTest();
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
  resetAuthForTest();
});

describe('AC4 retry schedule 3s then 10s', () => {
  test('retries once at 3s and once at 10s with a fixed sequence', async () => {
    loginAlwaysFails();
    const done = login().catch((e) => e);
    expect(wx.login).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(2999);
    expect(wx.login).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(wx.login).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(9999);
    expect(wx.login).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1);
    expect(wx.login).toHaveBeenCalledTimes(3);
    await jest.advanceTimersByTimeAsync(60000);
    expect(wx.login).toHaveBeenCalledTimes(3);
    await done;
  });

  test('stops retrying as soon as one attempt succeeds', async () => {
    loginFailsThenSucceeds();
    const done = login();
    expect(wx.login).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(3000);
    const snapshot = await done;
    expect(snapshot.auth_status).toBe('verified');
    expect(wx.login).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(60000);
    expect(wx.login).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  test('stopRetryTimers clears pending retry timers', async () => {
    loginAlwaysFails();
    const done = login().catch((e) => e);
    expect(wx.login).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(0);
    expect(jest.getTimerCount()).toBeGreaterThan(0);
    stopRetryTimers();
    expect(jest.getTimerCount()).toBe(0);
    await jest.advanceTimersByTimeAsync(60000);
    expect(wx.login).toHaveBeenCalledTimes(1);
    await done;
  });

  test('relogin during a pending retry reuses the in-flight promise', async () => {
    loginAlwaysFails();
    const done = login().catch((e) => e);
    const again = relogin().catch((e) => e);
    expect(wx.login).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(3000);
    expect(wx.login).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(10000);
    await Promise.all([done, again]);
    expect(wx.login).toHaveBeenCalledTimes(3);
  });

  test('after retries are exhausted a fresh login starts a new chain', async () => {
    loginAlwaysFails();
    const done = login().catch((e) => e);
    await jest.advanceTimersByTimeAsync(14000);
    await done;
    expect(wx.login).toHaveBeenCalledTimes(3);
    wx.request.mockImplementation((opts: any) =>
      opts.success({ statusCode: 200, data: { token: 'token-ok', expires_at: Date.now() + 3600000, auth_status: 'verified', enterprise_role: 'member' } }),
    );
    const retry = login();
    expect(wx.login).toHaveBeenCalledTimes(4);
    const snapshot = await retry;
    expect(snapshot.token).toBe('token-ok');
  });
});

