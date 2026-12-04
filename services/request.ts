import { ensureFresh, relogin, getAuth } from './auth';
declare const wx: any;
export async function request(opt: any): Promise<any> {
  try { await ensureFresh(); } catch (e) { /* 续期失败：保留旧令牌，本次按旧状态发出，401 时再由 relogin 兜底 */ }
  const send = () => new Promise<any>((ok, no) => wx.request({ ...opt, header: { ...(opt.header || {}), Authorization: 'Bearer ' + getAuth().token }, success: (r: any) => ok(r), fail: no }));
  let r = await send();
  if (r.statusCode === 401) {
    await relogin();
    r = await send();
    if (r.statusCode === 401) throw new Error('401 after relogin');
  }
  return r;
}
