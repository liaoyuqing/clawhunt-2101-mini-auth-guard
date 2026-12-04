import { ensureFresh, relogin, getAuth } from './auth';
declare const wx: any;
function wxApi(): any {
  if (typeof wx !== 'undefined') return wx;
  if (typeof globalThis !== 'undefined' && (globalThis as any).wx) return (globalThis as any).wx;
  return undefined;
}
export async function request(opt: any): Promise<any> {
  try { await ensureFresh(); } catch (e) { /* 续期失败：保留旧令牌，本次按旧状态发出，401 时再由 relogin 兜底 */ }
  const send = () => new Promise<any>((ok, no) => {
    const api = wxApi();
    if (!api) { no(new Error('wx.request unavailable')); return; }
    const header: any = {};
    const src = opt && opt.header ? opt.header : {};
    Object.keys(src).forEach((k) => { if (k.toLowerCase() !== 'authorization') header[k] = src[k]; });
    header.Authorization = 'Bearer ' + getAuth().token;
    api.request({
      url: opt && opt.url,
      method: (opt && opt.method) || 'GET',
      data: opt ? opt.data : undefined,
      header,
      success: (r: any) => ok(r),
      fail: no,
    });
  });
  let r = await send();
  if (r.statusCode === 401) {
    await relogin();
    r = await send();
    if (r.statusCode === 401) throw new Error('401 after relogin');
  }
  return r;
}
