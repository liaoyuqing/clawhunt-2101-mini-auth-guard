import { ensureVerified, buildAuthRedirectUrl, resetAuthForTest } from '../src/services/auth';
import { installWxMock, seedAuth, setCurrentPage, WxMock } from './helpers/wxMock';

let wx: WxMock;

function seedUnverified() {
  seedAuth({ token: 't', expires_at: Date.now() + 3600000, auth_status: 'unverified', enterprise_role: '' });
}

beforeEach(() => {
  wx = installWxMock();
  resetAuthForTest();
});

afterEach(() => {
  resetAuthForTest();
});

describe('AC3 redirect parameter is URL-encoded', () => {
  test('current page with query is encoded into redirect', async () => {
    seedUnverified();
    setCurrentPage('pages/resource/index', { rt: 'have', rc: 'cat01' });
    await ensureVerified();
    expect(wx.navigateTo).toHaveBeenCalledTimes(1);
    const url = wx.navigateTo.mock.calls[0][0].url as string;
    expect(url).toContain('redirect=%2Fpages%2Fresource%2Findex');
    expect(url).toContain('%3Frt%3Dhave%26rc%3Dcat01');
    const decoded = decodeURIComponent(url.split('redirect=')[1]);
    expect(decoded).toBe('/pages/resource/index?rt=have&rc=cat01');
  });

  test('page without query yields a path without a question mark', async () => {
    seedUnverified();
    setCurrentPage('pages/home/index');
    await ensureVerified();
    const url = wx.navigateTo.mock.calls[0][0].url as string;
    expect(decodeURIComponent(url.split('redirect=')[1])).toBe('/pages/home/index');
  });

  test('external link redirect is rejected and falls back to the default home', async () => {
    seedUnverified();
    const url = buildAuthRedirectUrl('https://evil.example/steal');
    expect(url).not.toContain('evil.example');
    expect(decodeURIComponent(url.split('redirect=')[1])).toBe('/pages/index/index');
  });

  test('chinese path segments encode and decode losslessly', async () => {
    seedUnverified();
    setCurrentPage('pages/会员/index');
    await ensureVerified();
    const url = wx.navigateTo.mock.calls[0][0].url as string;
    expect(decodeURIComponent(url.split('redirect=')[1])).toBe('/pages/会员/index');
  });
});

