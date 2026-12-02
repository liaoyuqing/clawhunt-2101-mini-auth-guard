import { ensureVerified, resetAuthForTest } from '../src/services/auth';
import { installWxMock, seedAuth, WxMock } from './helpers/wxMock';

let wx: WxMock;

beforeEach(() => {
  wx = installWxMock();
  resetAuthForTest();
});

afterEach(() => {
  resetAuthForTest();
});

describe('AC2 pending guard does not redirect', () => {
  test('pending shows reviewing hint and never navigates', async () => {
    seedAuth({ token: 't', expires_at: Date.now() + 3600000, auth_status: 'pending', enterprise_role: 'member' });
    const ok = await ensureVerified();
    expect(ok).toBe(false);
    expect(wx.navigateTo).not.toHaveBeenCalled();
    expect(wx.showModal).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('审核中') }),
    );
  });

  test('confirming the pending modal still does not navigate', async () => {
    seedAuth({ token: 't', expires_at: Date.now() + 3600000, auth_status: 'pending', enterprise_role: 'member' });
    await ensureVerified('/pages/protected/index');
    expect(wx.showModal).toHaveBeenCalledTimes(1);
    expect(wx.navigateTo).not.toHaveBeenCalled();
  });

  test('missing auth_status is treated as none and enters the auth flow', async () => {
    seedAuth({ token: 't', expires_at: Date.now() + 3600000, enterprise_role: 'member' });
    const ok = await ensureVerified();
    expect(ok).toBe(false);
    expect(wx.showModal).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('认证会员') }),
    );
    expect(wx.navigateTo).toHaveBeenCalledTimes(1);
  });
});

