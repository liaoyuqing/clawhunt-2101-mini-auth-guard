export interface WxMock {
  login: jest.Mock;
  request: jest.Mock;
  showModal: jest.Mock;
  navigateTo: jest.Mock;
  getStorageSync: jest.Mock;
  setStorageSync: jest.Mock;
  __storage: Record<string, unknown>;
}

export function installWxMock(): WxMock {
  const storage: Record<string, unknown> = {};
  const wx: WxMock = {
    login: jest.fn(),
    request: jest.fn(),
    showModal: jest.fn((opts: any) => {
      if (opts && typeof opts.success === 'function') opts.success({ confirm: true, cancel: false });
    }),
    navigateTo: jest.fn(),
    getStorageSync: jest.fn((key: string) => storage[key]),
    setStorageSync: jest.fn((key: string, value: unknown) => {
      storage[key] = value;
    }),
    __storage: storage,
  };
  (globalThis as any).wx = wx;
  (globalThis as any).getCurrentPages = jest.fn(() => []);
  return wx;
}

export function seedAuth(snapshot: Record<string, unknown>): void {
  (globalThis as any).wx.setStorageSync('auth', snapshot);
}

export function setCurrentPage(route: string, options?: Record<string, unknown>): void {
  (globalThis as any).getCurrentPages = jest.fn(() => [{ route, options: options || {} }]);
}

