# clawhunt-2101-mini-auth-guard

小程序静默登录与认证守卫（TypeScript + Jest）。

    npm install && npm test

    // verified 放行；pending 提示不跳转；其余跳转认证页
    if (!(await ensureVerified())) return;

回跳只允许 /pages/、/pkg-member/ 前缀；剩余有效期不足 10 分钟静默续期。