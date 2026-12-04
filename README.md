# clawhunt-2101-mini-auth-guard

微信原生小程序静默登录、登录态缓存、认证守卫（TypeScript + Jest）。

## 运行与测试
    npm install
    npx tsc --noEmit
    npx jest --runInBand
测试全部使用 wx mock，不需要真机或微信运行时。

## 目录
- services/auth.ts：login / relogin / ensureFresh / ensureVerified / refreshAuthState / getAuth / subscribeAuth
- services/request.ts：请求层，先 ensureFresh 续期，401 时 relogin 后重放一次
- store/auth.ts：全局 store 登录态字段 token / expires_at / auth_status / enterprise_role
- utils/logger.ts：token 与 Authorization 脱敏
- app.ts：onLaunch 接入

## app.onLaunch 接入
    import { appOnLaunch } from './services/auth';
    App({ onLaunch() { appOnLaunch(); } });
登录失败仅输出脱敏错误码（参数均为字符串），不打印原始错误对象、堆栈或响应体。

## 守卫用法
    // verified 放行；pending 弹「认证审核中，请耐心等待」不跳转；
    // 其余弹「该功能仅对认证会员开放」确认框，点确认才跳转，点取消不跳转
    if (!(await ensureVerified())) return;
ensureVerified() 的返回值是唯一判据：返回 false（未认证、审核中、取消、弹窗失败）时调用方必须立即 return，不得继续执行受保护动作。

## relogin() 在请求层
    await ensureFresh();                 // 剩余 < 10 分钟或已过期先等续期
    let r = await send();
    if (r.statusCode === 401) { await relogin(); r = await send(); }
续期失败处理：保留旧 token 不清除，本次按旧状态继续，下次请求再试；401 时由 relogin 重新登录。
重放仍 401 或 relogin 失败时 request() 抛出，由页面回退游客态展示公开内容。
单飞清理：flight 在 Promise settle 的微任务里清空，不依赖 setTimeout，fake timers 下同样有效。
安全：request() 只显式传递 url/method/data/header，Authorization 单独构造，不 spread 整个 opt；token 仅存在于内存与缓存 auth，不打印、不进 URL。

## refreshAuthState() 调用时机
认证状态变化（如认证通过）后调用：向服务端重新拉取登录态，写回缓存与 store，再广播给已打开页面。

## 登录接口对接点
登录 POST /api/mini/auth/login（取 code 换 token）；状态 GET /api/mini/auth/state（携带 Authorization）。
两项属别的工单，本仓库用 wx.request 桩/mock 先行，接入时替换为真实接口地址即可。

## 缓存与白名单
缓存键 auth；读取时若 token 已过期（expires_at <= Date.now()）立即清空 store 与缓存并返回 unauthenticated，过期凭证不长期驻留。
redirect 仅允许 /pages/、/pkg-member/ 前缀且单个 / 开头。
外部传入的 redirect 若含 ? 或 #（可能造成二次 query 注入）一律回落首页，合法值再整体 encodeURIComponent。
