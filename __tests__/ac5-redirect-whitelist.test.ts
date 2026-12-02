import { ensureVerified, buildAuthRedirectUrl, isInternalRedirect, resetAuthForTest } from '../src/services/auth';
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

describe('AC5 redirect whitelist rejects open redirects', () => {
  test('https:// external link is rejected and falls back to default home', () => {
    const url = buildAuthRedirectUrl('https://evil.example/steal');
    expect(url).not.toContain('evil.example');
    expect(decodeURIComponent(url.split('redirect=')[1])).toBe('/pages/index/index');
  });

  test('protocol-relative // link is rejected', () => {
    const url = buildAuthRedirectUrl('//evil.example/steal');
    expect(url).not.toContain('evil.example');
    expect(decodeURIComponent(url.split('redirect=')[1])).toBe('/pages/index/index');
  });

  test('javascript: pseudo-protocol is rejected', () => {
    const url = buildAuthRedirectUrl('javascript:alert(1)');
    expect(url).not.toContain('javascript');
    expect(decodeURIComponent(url.split('redirect=')[1])).toBe('/pages/index/index');
  });

  test('path outside whitelisted prefixes is rejected', () => {
    const url = buildAuthRedirectUrl('/other/secret');
    expect(url).not.toContain('secret');
    expect(decodeURIComponent(url.split('redirect=')[1])).toBe('/pages/index/index');
  });

  test('whitelisted internal path is preserved and encoded', () => {
    seedUnverified();
    setCurrentPage('pages/resource/index', { rt: 'have', rc: 'cat01' });
    const url = buildAuthRedirectUrl('/pages/resource/index?rt=have&rc=cat01');
    expect(isInternalRedirect('/pages/resource/index?rt=have&rc=cat01')).toBe(true);
    expect(url).toContain('redirect=%2Fpages%2Fresource%2Findex%3Frt%3Dhave%26rc%3Dcat01');
    expect(decodeURIComponent(url.split('redirect=')[1])).toBe('/pages/resource/index?rt=have&rc=cat01');
  });

  test('backslash path is rejected', () => {
    const url = buildAuthRedirectUrl('/pages\\evil');
    expect(decodeURIComponent(url.split('redirect=')[1])).toBe('/pages/index/index');
  });

  test('ensureVerified uses the same whitelist for unverified users', async () => {
    seedUnverified();
    setCurrentPage('pages/resource/index', { rt: 'have' });
    await ensureVerified('/other/outside');
    const url = wx.navigateTo.mock.calls[0][0].url as string;
    expect(decodeURIComponent(url.split('redirect=')[1])).toBe('/pages/index/index');
  });
});
