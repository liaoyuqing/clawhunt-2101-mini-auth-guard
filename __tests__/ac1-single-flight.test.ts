import { login, relogin, resetAuthForTest } from '../src/services/auth';
import { installWxMock, WxMock } from './helpers/wxMock';

let wx: WxMock;

function loginSucceeds() {
  wx.login.mockImplementation((opts: any) => opts.success({ code: 'code-1' }));
  wx.request.mockImplementation((opts: any) =>
    opts.success({ statusCode: 200, data: { token: 'token-1', expires_at: Date.now() + 3600000, auth_status: 'verified', enterprise_role: 'member' } }),
  );
}

beforeEach(() => {
  wx = installWxMock();
  resetAuthForTest();
});

afterEach(() => {
  resetAuthForTest();
});

describe('AC1 single-flight login', () => {
  test('5 concurrent login() calls hit wx.login exactly once and share one result', async () => {
    loginSucceeds();
    const results = await Promise.all([login(), login(), login(), login(), login()]);
    expect(wx.login).toHaveBeenCalledTimes(1);
    expect(results.every((r) => r === results[0])).toBe(true);
    expect(results[0].token).toBe('token-1');
  });

  test('loginPromise is cleared in finally so relogin starts a fresh login', async () => {
    loginSucceeds();
    await login();
    expect(wx.login).toHaveBeenCalledTimes(1);
    await relogin();
    expect(wx.login).toHaveBeenCalledTimes(2);
  });

  test('a failing first login rejects every caller with the same error', async () => {
    jest.useFakeTimers();
    wx.login.mockImplementation((opts: any) => opts.fail({ errMsg: 'login down' }));
    wx.request.mockImplementation((opts: any) => opts.fail({ errMsg: 'network down' }));
    const promises = [login(), login(), login(), login(), login()].map((p) => p.catch((e) => e));
    await jest.advanceTimersByTimeAsync(13000);
    const errors = await Promise.all(promises);
    expect(errors.every((e) => e === errors[0])).toBe(true);
    expect(errors[0]).toBeInstanceOf(Error);
    jest.useRealTimers();
  });
});

