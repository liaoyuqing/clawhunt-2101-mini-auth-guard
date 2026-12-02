import { BASE_URL } from '../config';

export interface HttpOptions {
  method?: string;
  data?: unknown;
  header?: Record<string, string>;
}

export class HttpError extends Error {
  readonly statusCode: number;
  readonly data: unknown;
  constructor(statusCode: number, data: unknown) {
    super('HTTP ' + statusCode);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.data = data;
  }
}

export function rawRequest<T>(path: string, options: HttpOptions = {}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    wx.request({
      url: BASE_URL + path,
      method: options.method || 'GET',
      data: options.data,
      header: options.header,
      success(res: { statusCode: number; data: T }) {
        if (res && res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data);
        } else {
          reject(new HttpError(res ? res.statusCode : 0, res ? res.data : undefined));
        }
      },
      fail(err: { errMsg?: string }) {
        reject(new Error('request failed: ' + (err && err.errMsg ? err.errMsg : 'unknown')));
      },
    });
  });
}
