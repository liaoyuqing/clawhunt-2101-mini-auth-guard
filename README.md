# 小程序静默登录、登录态缓存与认证守卫

微信原生小程序 + TypeScript 的登录基建示例：静默登录（单飞）、登录态本地缓存与全局 store、请求拦截器（提前续期 + 401 重放一次）、认证守卫（verified / pending / unverified 三态）以及失败重试序列。全部逻辑以 Jest 单元测试覆盖，测试里的微信 API 用 mock 替代。

> 本仓库只使用虚构测试数据，不含任何真实个人信息、企业信息或客户名称。配置与密钥只从环境变量读取。

## 1. 依赖与运行环境

- 运行时：微信基础库（原生小程序），开发与测试用 Node.js 18 及以上（实测 Node 20+ 可用）。
- 依赖：业务代码零第三方运行时依赖；仅自封装 `wx.request` 的 Promise 版本。
- 开发依赖（devDependencies）：`typescript`、`jest`、`ts-jest`、`@types/jest`、`@types/node`。
- 安装：

```bash
npm install
```

- 类型检查：

```bash
npm run typecheck
```

预期输出：无类型错误，命令退出码 0。

- 运行测试：

```bash
npm test
```

预期输出：`Tests: 22 passed, 22 total`，`Test Suites: 5 passed, 5 total`，退出码 0。

- 一键跑全部检查并生成证据：

```bash
npm run checks
```

它会把真实结果写入 `docs/checks/typecheck.log`、`docs/checks/jest.log`、`docs/checks/jest-result.json`、`docs/checks/ac-states.log`、`docs/checks/summary.json`，并在控制台打印 `testFiles=5 tests=22 jestExit=0 typecheckExit=0`。

### 与外部系统的对接点（当前用 mock）

本项目不连接真实后端，以下接口在测试中全部 mock。真实接入时按下表替换：

| 用途 | 方法与路径 | 请求体 | 响应字段 |
| --- | --- | --- | --- |
| 登录 | POST `/api/mini/auth/login` | `{ code }` | `{ token, expires_at, auth_status, enterprise_role }` |
| 拉取最新认证状态 | GET `/api/mini/me` | 无 | `{ auth_status, enterprise_role }` |
| 认证页 | 页面路径 `/pkg-member/auth/index?redirect=<编码后的当前页路径>` | - | - |

- 基本信息（接口基地址）来自环境变量 `MINI_API_BASE_URL`，代码里不写死地址；未配置时为空字符串，需在真实部署时注入。
- `expires_at` 为绝对时间戳（毫秒）；若后端只给 `expires_in`（秒），`buildSnapshot` 会用 `Date.now() + expires_in*1000` 折算。
- 微信侧只使用 `wx.login`、`wx.request`、`wx.showModal`、`wx.navigateTo`、`wx.getStorageSync`、`wx.setStorageSync`，无第三方 SDK，不向境外发送数据。

## 2. 目录结构

```
src/
  app.ts                 # App()：onLaunch 触发登录，onHide 清重试定时器
  config.ts              # 常量：接口路径、缓存 key、10 分钟提前量、RETRY_DELAYS
  types.ts               # AuthSnapshot / AuthStatus
  wx.d.ts                # 微信全局对象类型声明（仅测试与编译用）
  services/
    auth.ts              # 核心：login/relogin/ensureVerified/refreshAuthState/getAuth/onAuthChanged
    request.ts           # 请求拦截器：提前续期 + 401 重放一次
    http.ts              # wx.request 的 Promise 封装
  store/auth.ts          # 登录态字段与订阅
  utils/logger.ts        # 敏感字段脱敏
  pages/index/index.ts   # 首页：游客可浏览，受保护操作走 ensureVerified
  pages/auth/index.ts    # 认证页：读取 redirect 回填
__tests__/
  ac1-single-flight.test.ts
  ac2-pending-no-redirect.test.ts
  ac3-redirect-encode.test.ts
  ac4-retry-schedule.test.ts
  ac5-redirect-whitelist.test.ts
  helpers/wxMock.ts
scripts/run-checks.mjs
docs/checks/                # 现算证据（日志 + 机读 JSON）
```

## 3. 缓存结构与过期策略

登录成功后写入本地缓存，键为 `auth`，值为四个字段：

```ts
wx.setStorageSync('auth', {
  token,            // 访问令牌，仅存本地缓存，绝不打印到日志
  expires_at,       // 绝对过期时间戳（毫秒）
  auth_status,      // 'verified' | 'pending' | 'unverified' | 'none'
  enterprise_role,  // 企业角色标识，如 'member'
});
```

过期策略：

- 请求拦截器在每次携带鉴权的请求前计算 `expires_at - now`，当该值小于 `600000`（10 分钟）时，先 `await relogin()` 主动续期，再发请求；不会等到 401 才补救。
- 若请求仍返回 401，则 `await relogin()` 后把原请求重放一次（只重放一次，避免死循环）。
- `relogin()` 内部同样走单飞：多个页面同时触发续期或 401 时，只会真正登录一次。
- 令牌只存在本地缓存与内存 store，`utils/logger` 把 `token`、`Authorization` 等敏感字段统一脱敏为 `Bearer ***`，日志里看不到明文令牌。

## 4. 重试时序说明

登录失败后的重试是固定序列 `RETRY_DELAYS = [3000, 10000]`：

```
t = 0s      第 1 次登录尝试（首次）
t = 3s      第 2 次尝试
t = 10s     第 3 次尝试（从第 2 次失败后计 10s）
此后不再重试（共 3 次，含首次）
```

- 任一次成功立即停止，清空剩余定时器；三次都失败则以最后一次错误 reject，首页仍以游客身份浏览公开内容。
- 页面卸载或 `App.onHide` 调用 `stopRetryTimers()` 会清掉所有待执行的定时器，并让进行中的等待立即结束；不会留下悬挂的 Promise 或定时器。
- 重试期间用户手动触发 `relogin()` 会复用同一个进行中的 Promise，不会叠加定时器或重复登录。

## 5. 认证守卫 `ensureVerified` 三种状态用法

`ensureVerified(redirect?)` 返回 `Promise<boolean>`：`true` 表示已放行，`false` 表示被拦截。

### 5.1 verified（已认证，直接放行）

```ts
import { ensureVerified } from '../../services/auth';

async function onTapPublish() {
  const ok = await ensureVerified();
  if (!ok) return;           // 理论上 verified 不会走到这里
  // 直接执行需要认证的操作，例如进入发布表单
  wx.navigateTo({ url: '/pkg-resource/publish/index' });
}
```

### 5.2 pending（审核中，提示但不跳转）

```ts
import { ensureVerified } from '../../services/auth';

async function onTapContact() {
  const ok = await ensureVerified();
  if (!ok) return;           // pending 分支：弹出「认证审核中，请耐心等待」，不跳转
  // 放行逻辑
}
```

`pending` 分支只调用 `wx.showModal({ content: '认证审核中，请耐心等待' })` 并返回 `false`，不会调用 `wx.navigateTo`。

### 5.3 unverified / none（未认证，提示后跳认证页并带 redirect）

```ts
import { ensureVerified } from '../../services/auth';

async function onTapDownload() {
  const ok = await ensureVerified();   // 内部弹出「该功能仅对认证会员开放」并在确认后跳转
  if (!ok) return;
  // 放行逻辑
}
```

`unverified`/`none` 分支会弹出「该功能仅对认证会员开放」，确认后 `wx.navigateTo({ url: '/pkg-member/auth/index?redirect=<编码后的当前页路径>' })`。当前页路径由 `getCurrentPages()` 最后一页的 `route + options` 拼成，整段用 `encodeURIComponent` 编码，认证页解码后回填。

防开放重定向（白名单式判定）：`src/services/auth.ts` 导出的 `isInternalRedirect(target)` 采用白名单，只有同时满足以下全部条件才算合法内部路径，否则一律回落到默认首页 `/pages/index/index`：

- 必须以单个 `/` 开头，且不能以 `//` 开头（挡掉协议相对地址，如 `//evil.example`）；
- 不含协议前缀（用 `^[a-zA-Z][a-zA-Z0-9+.-]*:` 正则挡掉 `https:`、`javascript:`、`data:` 等）；
- 不含反斜杠 `\`（挡掉 `\\evil` 之类的变体）；
- 必须命中允许的页面前缀白名单（定义在 `src/config.ts` 的 `ALLOWED_REDIRECT_PREFIXES`）。

允许前缀清单（`src/config.ts`）：`/pages/`、`/pkg-member/`。`buildAuthRedirectUrl` 与 `ensureVerified` 都走同一个 `isInternalRedirect` 判定，不另开分支。这套规则由 `__tests__/ac5-redirect-whitelist.test.ts` 覆盖：`https://`、`//`、`javascript:`、`/other/` 四种输入均回落默认首页，合法的 `/pages/resource/index?rt=have&rc=cat01` 保留并正确编码。

## 6. 四条验收标准的逐条复现步骤

以下命令均在仓库根目录执行，退出码为真实值。

### AC1 并发 5 个请求时 wx.login 只被调用 1 次

- 入口/输入：`__tests__/ac1-single-flight.test.ts`，`wx.login` 与 `wx.request` 用 mock。
- 操作：`await Promise.all([login(), login(), login(), login(), login()])`。
- 预期结果：`wx.login` 只被调用 1 次；五个返回值是同一个对象引用；结束后再次 `relogin()` 触发第 2 次登录（证明 Promise 已清空）。
- 证据文件：`__tests__/ac1-single-flight.test.ts`（3 条用例）、`docs/checks/jest.log`。

```bash
npx jest __tests__/ac1-single-flight.test.ts --runInBand
```

### AC2 auth_status=pending 时 ensureVerified 不跳转并给出审核中提示

- 入口/输入：`__tests__/ac2-pending-no-redirect.test.ts`，缓存写入 `auth_status: 'pending'`。
- 操作：`await ensureVerified()`。
- 预期结果：返回 `false`；`wx.navigateTo` 未被调用；`wx.showModal` 收到内容包含「审核中」。
- 证据文件：`__tests__/ac2-pending-no-redirect.test.ts`（3 条用例）、`docs/checks/jest.log`。

```bash
npx jest __tests__/ac2-pending-no-redirect.test.ts --runInBand
```

### AC3 auth_status=unverified 时跳转路径带有编码后的 redirect 参数

- 入口/输入：`__tests__/ac3-redirect-encode.test.ts`，当前页设为 `pages/resource/index`，query `{ rt: 'have', rc: 'cat01' }`。
- 操作：`await ensureVerified()`。
- 预期结果：`wx.navigateTo` 的 URL 含 `redirect=%2Fpages%2Fresource%2Findex` 与 `%3Frt%3Dhave%26rc%3Dcat01`；`decodeURIComponent` 后等于 `/pages/resource/index?rt=have&rc=cat01`；外链 redirect 被拒绝并回落默认首页。
- 证据文件：`__tests__/ac3-redirect-encode.test.ts`（4 条用例）、`docs/checks/jest.log`。

```bash
npx jest __tests__/ac3-redirect-encode.test.ts --runInBand
```

### AC4 登录失败后在 3s、10s 各重试一次（使用假定时器断言）

- 入口/输入：`__tests__/ac4-retry-schedule.test.ts`，`jest.useFakeTimers()`，登录接口 mock 为持续失败。
- 操作：`login()` 后分别 `advanceTimersByTimeAsync(2999/1/9999/1/60000)`。
- 预期结果：t=0 调用 1 次；2999ms 时仍 1 次；3000ms 时 2 次；10999ms 时 2 次；11000ms 时 3 次；再前进 60s 仍 3 次；卸载后 `jest.getTimerCount()` 为 0。
- 证据文件：`__tests__/ac4-retry-schedule.test.ts`（5 条用例，使用假定时器）、`docs/checks/jest.log`。

```bash
npx jest __tests__/ac4-retry-schedule.test.ts --runInBand
```

### 附加安全用例：AC5 redirect 白名单

四条正式验收之外的补充用例，专门验证防开放重定向白名单（对应正文「redirect 白名单」要求）。

- 入口/输入：`__tests__/ac5-redirect-whitelist.test.ts`。
- 操作：分别把 `https://evil.example/steal`、`//evil.example/steal`、`javascript:alert(1)`、`/other/secret`、`/pages\\evil` 交给 `buildAuthRedirectUrl`，把 `/pages/resource/index?rt=have&rc=cat01` 交给合法路径断言。
- 预期结果：前五种输入全部回落 `/pages/index/index`；合法的 `/pages/resource/index?rt=have&rc=cat01` 被保留并编码为 `redirect=%2Fpages%2Fresource%2Findex%3Frt%3Dhave%26rc%3Dcat01`。共 7 条用例。
- 证据文件：`__tests__/ac5-redirect-whitelist.test.ts`（7 条用例）、`docs/checks/jest.log`。

### 一键全量复跑

```bash
npm run checks
```

最后一行会打印 `testFiles=5 tests=22 jestExit=0 typecheckExit=0`。

## 7. 实测数字

由 `scripts/run-checks.mjs` 现算，证据落盘：

- 测试文件数：5
- 用例数：22（AC1 3 条 / AC2 3 条 / AC3 4 条 / AC4 5 条 / AC5 7 条）
- `jest` 退出码：0
- `tsc --noEmit` 退出码：0
- 证据文件：`docs/checks/jest.log`、`docs/checks/typecheck.log`、`docs/checks/jest-result.json`、`docs/checks/ac-states.log`、`docs/checks/summary.json`

## 8. 关于 mock 与外部权限的说明

- 所有微信能力（登录、请求、弹窗、跳转、缓存）都在测试里用内存 mock 替代，不依赖真实微信客户端。
- 后端接口均为 mock，不访问任何真实服务，不需要任何账号权限，无需密钥。
- 真实部署时，只需提供 `MINI_API_BASE_URL` 环境变量并按对接点实现两个接口，即可把 mock 换成真实请求。

## 9. 令牌与日志纪律

- 令牌只存本地缓存，不打印到日志。
- `utils/logger` 对 `token`、`Authorization` 等字段统一脱敏为 `Bearer ***`；对以 `Bearer` 开头的字符串也整体替换为 `Bearer ***`。
- 交付物与日志中不出现任何真实密钥、地址或个人信息。
