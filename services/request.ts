import { ensureFresh, relogin, getAuth } from './auth';
declare const wx: any;
export async function request(opt: any): Promise<any> {
  await ensureFresh();
  const send = () => new Promise<any>((ok, no) => wx.request({ ...opt, header: { ...(opt.header || {}), Authorization: 'Bearer ' + getAuth().token }, success: (r: any) => ok(r), fail: no }));
  let r = await send();
  if (r.statusCode === 401) { await relogin(); r = await send(); }
  return r;
}
