# clawhunt-2101-mini-auth-guard

微信原生小程序静默登录、登录态缓存与认证守卫（TypeScript + Jest）。

## 运行
    npm install
    npm test

## 守卫用法
    // verified 放行；pending 弹「审核中」不跳转；其余跳转认证页
    if (!(await ensureVerified())) return;

## redirect 白名单
只允许 `/pages/`、`/pkg-member/` 前缀且以单个 `/` 开头，其余回落首页。
