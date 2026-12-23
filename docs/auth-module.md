# Auth 认证登录模块落地方案

> 版本：0.2
> 日期：2026-12-16
> 定位：为 CloudBase One 底座补齐用户认证闭环，参考 cloudbaseone 已验证的会话语义重新落地，不照搬其整套后端框架。
> 状态：P0–P6 已实施；2026-12-17 已部署 `auth` 云函数并完成线上换票/会话/登出端到端验证；安全自检见 docs/auth-security-checklist.md。
> 参考实现：`e:/Revisions/cloudbaseone/apps/src/pages/Auth/` 与 `e:/Revisions/cloudbaseone/cloudbase/cloudfunctions/modules/identity/`。
> 设计基线：本仓库 `README.md`、`docs/apps-framework.md`、`docs/options-module.md`。
> 当前实现：服务端验签采用「解码 JWT 校验时窗 → 用 access_token 调网关 `/auth/v1/user/me` 复核 uid」；PG 访问采用 API Key + PostgREST RPC，不依赖 `PG_DSN` 与腾讯云长期密钥，详见第 0.1 节与第 6 节。

---

## 0. 现状基线与方案定位

### 0.1 技术可行性验证结论（2026-12-16 已完成）

**结论：验签路径可行，推荐路径 A。此前工作日志中"不引入 node-sdk 时无法可靠服务端验签"的结论过于悲观，应予修正**——准确说法是"无法做密码学验签或 token introspection"，但存在已在参考项目生产跑通的等效替代。

验证依据：

1. **官方文档确认 v3 支持 Node 全能力**：腾讯云《Node.js SDK》明确 `@cloudbase/node-sdk` 已停止维护，新项目直接用 `@cloudbase/js-sdk` v3（v3.11.3 已支持 Node.js 端全部功能），并单列"登录认证"能力。全局规范禁止的是 `@cloudbase/node-sdk` 这个包，**不是** Node 运行时的验签能力。
2. **最终落地实现（2026-12-17 线上实测通过）**：解码 access_token 取 uid 并校验 exp/iat 时窗，随后以该用户 access_token 调用 CloudBase Auth 网关 `GET /auth/v1/user/me`，由网关权威校验令牌签名、有效期与账号状态；返回 `sub/user_id` 必须与解码 uid 严格一致，否则 fail-closed。管理面 `getEndUserInfo` 方案因 API Key / CAM 凭证权限限制不采用，`CLOUDBASE_SECRET_ID/KEY` 不再需要。
3. **数据库访问**：个人版共享 PostgreSQL 不暴露 TCP 连接串（`PgSdk` 无法直连），`auth` 云函数改用 `CLOUDBASE_APIKEY` 经 `app.rdb()` 调用 `public.auth_dir_*` SECURITY DEFINER RPC（`database/migrations/0002_auth_directory_rpc.sql`、`0003_auth_directory_record.sql`）读写 `cms` 表；会话与封禁读写仍走 `app.database()` 文档集合。
4. **复用边界**：不修改 cloudbaseone 框架源码；消费方 HTTP 函数由构建器生成的入口直接引用框架仓的 `packages/runtime/src/middleware/http/server.ts`，本仓无需本地转发文件。

路径评估：

| 路径 | 结论 | 说明 |
|---|---|---|
| **A. 解码 + 网关 `/auth/v1/user/me` 复核（已落地并线上验证）** | 可行 | 解码 access_token payload 取 uid（兼容 `uid`/`sub`/`user_id`）；`exp` 须有限且未过期，`iat` 须存在且在近 7 天内、非未来；以该 access_token 调 `GET /auth/v1/user/me`，返回 `sub/user_id` 须与解码 uid 严格一致，任何异常 fail-closed；不依赖腾讯云静态密钥 |
| B. 管理面 `getEndUserInfo(uid)` + 长期密钥 | 不采用 | API Key 调用返回 `INVALID_ACCESS_TOKEN`；账号级登录凭据无 CAM 权限创建子账号密钥，个人版环境无法落地 |
| C. 用 access_token 直接调旧 `/auth/v1/user` | 不可行 | 返回 API NOT FOUND；`/auth/v1/user/me` 是当前有效复核入口 |

**实现约束（P0 必须落实）**：

- 网关核验无需静态密钥：`lib/admin-verifier.ts` 以用户 `access_token` 调 `/auth/v1/user/me` 并校验返回 `sub/user_id` 与解码 uid 严格一致；缺失或异常 fail-closed。资料缓存仅保存最近一次核验的白名单字段（email/nickname/avatar）供登录建号使用，资料落库后以 `cms.users` 为准。
- 共享 PG 不暴露 TCP 连接串：`lib/pg-directory.ts` 通过 `CLOUDBASE_APIKEY` + `app.rdb()` 调用 `public.auth_dir_*` RPC 读写 `cms` 表（RPC 为 SECURITY DEFINER，仅授予 `service_role`，撤销 PUBLIC）；缺少 `CLOUDBASE_APIKEY` 时启动 fail-fast。
- 严格 fail-closed：核验异常、用户不存在、返回 uid 不匹配一律 `null`；日志仅输出 `uidPrefix` / `code` / `requestId` 白名单摘要，禁止序列化 token 或用户档案字段。

> P0 按路径 A 落地 `lib/verify.ts`，并通过负向测试（伪造 token、不存在 uid、exp 篡改、iat 缺失、过期、权限异常）后方可进入 P2。第 3.2 节端点契约与第 2.2 节换票流程据此不变。

### 0.2 能力现状对比

| 维度 | 参考实现 `cloudbaseone` | 新底座 `cloudbaseone` 现状 | 本方案决策 |
|---|---|---|---|
| 登录方式 | 密码 / 邮箱 OTP / OAuth(Google、微信) / 二维码 | 仅密码桩（`Login.tsx` 用 email 字段） | 本期落地密码 + 邮箱 OTP + OAuth；二维码与 MFA 仅保留占位 |
| SDK 接入 | 自封装 `AuthClient`（V3），`persistence:'none'` | 原生 `@cloudbase/js-sdk` 3.11.3，`persistence:'session'` | 保留原生 SDK，统一 token 解析差异（见 P1 核实项） |
| 会话载体 | `wbo_sid` HttpOnly Cookie，30 天 | `session.ts` 只存白名单 user 到 sessionStorage | 沿用 Cookie 承载凭据，前端零凭据落盘 |
| 令牌刷新 | 无独立 refresh 端点，滑动续期 | 无 | 沿用滑动续期 + SDK 层刷新；2026-12-22 增补 `/auth/refresh` 与 `wbo_refresh` HttpOnly Cookie，支持浏览器端长期无感刷新 |
| CSRF | `HMAC-SHA256(sid, secret)` + `X-CSRF-Token` | 已有 `token-store.ts` + `request.ts` 注入 | 直接复用 |
| 换票端点 | `/auth/cloudbase/login` | 前端 `authService` 已写好，后端缺失 | 新建 `cloudfunctions/auth`，契约与前端现有签名一致 |
| 封禁 / 限流 | `login-block.ts` + 分布式限流 | 无 | 新建，复用 `cloudbaseone/runtime/middleware/security` |
| 权限模型 | `wbo_users.uid → wbo_roles.permissions` 三级缓存 | `permissionKeys` 字段存在但守卫直通 | 恢复 `guards.ts`，服务端 AuthGuard 强制校验 |
| 响应包络 | `{code:0,message,data,requestId}` | 通用 `code===0` + Options 六字段并存 | **Auth 走通用 `code===0`**（与 `authService` 对齐），Options 六字段保持不动 |
| MFA / 二维码 | 前端面板存在，后端路由缺失 | 无 | 本期不接入，列为后续阶段 |
| 运行时依赖 | 自研 middleware | `cloudbaseone/runtime/*`（guards、security、envelope） | 复用 `createBaseScope`、令牌桶、恒定时间比较；不重复造轮子 |

**方案定位**：不是另起炉灶，而是"把参考项目已验证的认证语义，按新底座的契约、包络和工程规范重新落地"，并补齐 `docs/apps-framework.md:55` 明确指出的三个断点——`/auth/session`、`/auth/cloudbase/login`、`/auth/logout`。

---

## 1. 模块目标、范围与非目标

**目标**：提供"CloudBase SDK 登录 → 服务端换票 → HttpOnly Cookie 会话 → RBAC 守卫 → 可审计、可限流、可恢复"的统一认证入口。

**范围内**：登录（密码 / OTP / OAuth）、登出、令牌签发与刷新、会话探测与恢复、CSRF、封禁与限流、权限校验、契约与错误码、配置项。

**非目标**（与 README 第 12 节一致）：本期不做 MFA 后端、不做扫码登录后端、不做单端顶号、不做租户任意代码执行；独立 refresh token 端点于 2026-12-22 增补落地。

---

## 2. 整体架构与核心流程

### 2.1 分层架构

```text
apps/src/pages/Auth/               登录页（密码 / OTP / OAuth 三种面板）
        ↓
apps/src/hooks/useAuth*.ts         登录状态管理（React Query mutation）
        ↓
apps/src/services/auth.service.ts 薄封装 request<T>，零业务逻辑
        ↓  request<T>：HttpOnly Cookie + X-CSRF-Token + code===0 解包
CloudBase 网关 /api/auth/*
        ↓
cloudfunctions/auth/               controller(zod) → service → store
        │  鉴权链：sid Cookie → uid → permissionKeys（服务端权威）
        ↓
CloudBase 文档数据库               auth_sessions / auth_codes / login_blocks / login_logs
        ↓
cloudbaseone/runtime               createBaseScope、令牌桶、恒定时间比较、限流原语

守卫层：apps/src/auth/guards.ts    authLoader（探测会话）+ permissionLoader（放行 / 403）
```

### 2.2 登录（换票）核心流程

```text
① 用户提交凭证
② 前端调用 CloudBase SDK 登录（signInWithPassword / OTP / OAuth 回调）
③ SDK 返回短命 access_token + uid
④ 前端 POST /auth/cloudbase/login
   Header: Authorization: Bearer <sdk access_token>
   Body:   { uid, provider, email?, deviceFingerprint? }
⑤ 服务端：校验 Bearer（见 0.1 节，验签路径待定）→ 命中封禁闸门则 403
   → 建会话 sid → 写 auth_sessions → Set-Cookie wbo_sid
   → 签发 csrfToken → 装配 user + permissions
⑥ 前端：setCsrfToken + setUserInfo → 跳转 redirect_to（同源校验）
```

关键约束：

- `sdkAccessToken` 只在换票请求中以 Bearer 出现一次，不写入任何前端存储。
- `provider` 必须服务端信任（以 token 实际来源为准，不采信客户端自报）。
- 步骤 ⑤ 的"校验 Bearer"由 `verify.ts` 解码 uid 并校验时窗，再经 `admin-verifier.ts` 以该 access_token 调网关 `/auth/v1/user/me` 复核身份；返回 uid 必须一致，不得用"前端传什么就信什么"代替，否则等于无鉴权。

### 2.3 登出流程

```text
前端 POST /auth/logout（带 Cookie + CSRF）
  → 服务端删除 auth_sessions 中的 sid + 撤销凭据黑名单 + 清权限缓存
  → Set-Cookie wbo_sid 过期（Max-Age=0 + Expires=1970）
  → 前端 clearAuth() + SDK signOut() → 跳 /login
```

幂等要求：服务端无论会话是否存在都返回成功并下发过期 Cookie；残留会话由 TTL 兜底。

### 2.4 令牌签发与刷新

| 层次 | 令牌 | 签发 | 刷新 | 存储 |
|---|---|---|---|---|
| SDK 层 | `access_token`（短命） | CloudBase SDK 登录后签发 | SDK 内部 `refreshSession`，前端 `getAccessToken()` 每次取最新 | 仅内存（`persistence:'session'`） |
| 业务层 | `sid`（会话） | 换票时由 `AUTH_SESSION_KEY` 派生 32 字节随机串 | **滑动续期 + 绝对寿命**：`/auth/session` 探测时剩余 TTL < 15 天则重置为 30 天，但不得超过 30 天绝对上限 | HttpOnly Cookie `wbo_sid` |
| 前端层 | `csrfToken` | `HMAC-SHA256(sid, secret)` | 会话探测时按当前 sid 重签 | sessionStorage（非凭据） |

**决策说明（2026-12-22 增补，2026-12-23 加固）**：为支持浏览器端长期无感刷新，提供独立 `/auth/refresh` 端点与 `wbo_refresh` HttpOnly Cookie，开启时一次登录同时下发 `wbo_sid` 与 `wbo_refresh` 两条 `Set-Cookie`（框架已扩展为支持数组值头）。刷新令牌以 CAS 原子消费、库内只存 sha256 摘要，轮换即撤销旧会话并沿用家族绝对寿命，重放触发家族全量吊销；端点默认关闭，需 `REFRESH_ENABLED=true`（且 `function.config.ts` 已列入 `optionalEnvKeys`）才会注入产物并开启。

### 2.5 会话管理（恢复与 401 幂等）

- **恢复**：登录页挂载时，先试 SDK 内存会话换票；失败则凭 `wbo_sid` 调 `/auth/session` 重建 `csrfToken` + `userInfo`。两条路径串行，均失败则静默停留登录页。
- **401 处理**：任意请求 401 → `sessionCheck()` 探测 → 有效则回填会话并对原请求**幂等重试一次**；确认失效才 `clearAuth()` + SDK `signOut()` + 跳登录页。并发由单例锁保护，避免多请求同时踢出。
- **失效联动**：改密、删除用户时按 uid 批量吊销会话（`revokeUserSessions(uid)`）并清权限缓存。

---

## 3. 关键接口与数据结构

### 3.1 契约包 `packages/contracts`（新建，对齐"契约先行"）

README 规划的 `@cloudbaseone/contracts` 目前不存在，Auth 与 Options 都需要它。建议先建最小可用版本：

```text
packages/contracts/
├─ src/api-response.ts     ApiCode、ApiEnvelope<T>、ApiBizError 常量
├─ src/auth.ts             LoginProvider、LoginResult、SessionState、AuthUser DTO
├─ src/permission.ts       权限码常量（options:read、options:update…）
└─ src/endpoints.ts        端点路径常量
```

> 注：`docs/options-module.md` 记录 P0 契约曾建后迁出，当前仓库无 `packages/contracts`；本方案为新一次引入，需与 Options 端最终落点（cloudbaseone）协调，避免两套契约源。

### 3.2 端点清单

| 方法 | 路径 | 鉴权 | 入参 | 出参 |
|---|---|---|---|---|
| POST | `/auth/cloudbase/login` | Bearer SDK token（验签路径待定） | `{uid,provider,email?,deviceFingerprint?}` | `LoginResult` |
| POST | `/auth/login/failure` | 无（限流） | `{username,deviceFingerprint?,provider?}` | `{remaining?,details?:{blocked?}}` |
| POST | `/auth/local/login` | 无（限流） | `{username,password}` | `LoginResult` + 双 Cookie |
| POST | `/auth/refresh` | `wbo_refresh` Cookie（需开启） | — | `{csrfToken,user}` + 双新 Cookie |
| GET | `/auth/session` | Cookie | — | `SessionState \| null` |
| POST | `/auth/logout` | Cookie + CSRF | — | `{ok:true}` + 过期双 Cookie |
| POST | `/auth/password` | 会话 + CSRF + 同 uid SDK Bearer | — | `{ok:true}` |
| POST | `/auth/mfa/verify` | 会话（本期占位） | `{token}` | `{valid}` |
| POST | `/auth/mfa/recovery` | 会话（本期占位） | `{code}` | `{valid}` |

统一响应包络使用通用 `{ code:0, message, data, requestId, timestamp }`（与 `apps/src/utils/api-response.ts` 一致），`requestId` 由 `createBaseScope` 生成。

### 3.3 核心类型定义

```ts
type LoginProvider = 'password' | 'email' | 'google' | 'wechat' | 'oauth'

interface AuthUser {            // 前端可见白名单，绝不含敏感字段
    uid: string
    nickname: string
    avatar: string
    role: string
    permissions: string[]
}

interface LoginResult {
    sessionId: string           // 仅用于确认签发；凭据在 Cookie 中
    csrfToken: string
    user: AuthUser
    registrationStatus: 'registered' | 'needs_completion'
}

interface SessionState {
    authenticated: true
    uid: string
    csrfToken: string
    user: AuthUser
    permissions: string[]
}

interface AuthSessionDoc {      // auth_sessions 集合
    _id: string                 // = sid
    uid: string
    provider: LoginProvider
    createdAt: number
    expiresAt: number
    refreshExpiresAt: number
    lastSeenAt: number
    status: 'active' | 'revoked'
    _expireAt: Date             // TTL 自动清理
}

interface LoginBlockDoc {       // login_blocks 集合
    dimension: 'ip' | 'username'
    key: string                 // 必须规范化为白名单字符集后拼接（见第 5 节）
    count: number
    windowStart: number
    lockedUntil: number
}
```

### 3.4 云函数目录 `cloudfunctions/auth`（新建）

```text
cloudfunctions/auth/
├─ index.ts                  入口：createBaseScope + 路由分发
├─ function.config.ts
├─ routes/
│  ├─ login.ts               /cloudbase/login、/login/failure
│  ├─ session.ts             /session、/logout
│  └─ mfa.ts                 占位
├─ middleware/
│  ├─ chain.ts               来源准入 → 方法 → 限流 → 会话/CSRF → 权限
│  └─ context.ts             AuthScope（createBaseScope + uid/sid/permissions）
├─ lib/
│  ├─ session.ts             sid 签发、滑动续期、吊销（复用 device-auth 语义）
│  ├─ csrf.ts                HMAC 签发 + timingSafeEqual 校验
│  ├─ lockout.ts             封禁计数（复用 runtime/security/window-counter）
│  ├─ permissions.ts         uid → permissions 三级缓存，fail-closed
│  ├─ verify.ts              服务端凭据验签（0.1 节选定路径的落点）
│  └─ response.ts            code===0 包络 + 错误归一
└─ （契约测试 + 负向测试统一位于 __tests__/auth.test.ts）
```

### 3.5 前端落点（在现有文件上补齐，不另建体系）

| 文件 | 动作 |
|---|---|
| `apps/src/services/auth.service.ts` | 保留三端点签名，补 `reportFailure`；类型改用 `@cloudbaseone/contracts` |
| `apps/src/pages/Auth/Login.tsx` | 拆分为 `PasswordLoginPanel` / `EmailOtpPanel` / `OAuthButtons`，新增设备指纹与封禁提示 |
| `apps/src/auth/guards.ts` | `authLoader` 改为会话探测，`permissionLoader` 改为权限比对，失败跳 `/login?redirect_to=` 或 `/403` |
| `apps/src/auth/session.ts` | 保持白名单存储，新增会话恢复写入口 |
| `apps/src/utils/request.ts` | 401 幂等重试链（复用 `createApiClient` 的 `requestId`） |
| `apps/src/hooks/` | 新增 `useLogin`、`useSessionRestore`、`useCountdown`，均为 React Query / 纯状态 hook |

---

## 4. 与现有代码及文档设计的对齐方式

| 对齐对象 | 具体做法 |
|---|---|
| `README.md` 端点约定 | Auth 属用户鉴权，走 `/api/auth/*`（`public.` 语义）；管理端点继续用 `admin.` 前缀 |
| `README.md` 权限与安全边界 | 服务端 AuthGuard + DTO 白名单 + RLS/租户注入 + 审计；前端仅体验控制 |
| `README.md` 契约先行 | 先落 `packages/contracts`，云函数与前端共同依赖，禁止各自内联类型 |
| `docs/apps-framework.md` | 恢复 `guards.ts` 会话探测与权限校验，后端补齐三个端点；保留"未配置环境仍可渲染"的降级行为 |
| `docs/options-module.md` | Options 六字段包络与 Auth `code===0` 包络**有意并存**，Auth 侧不引入六字段；两个模块的权限码共用 `contracts/permission.ts` |
| `apps/src/utils/request.ts` | 复用其超时、指数退避、4xx 不重试、`credentials:'include'`、CSRF 注入，不新建请求层 |
| `docs/options-security-checklist.md` | 打通守卫后，补齐第 4 节标注的"前端管理页面未接入鉴权"负向测试 |
| `cloudbaseone` workspace | 复用 `runtime/middleware` 的限流、恒定时间比较、`runtime/shared/envelope` 的 requestId；不重复造轮子 |
| 参考项目 `Auth/` 目录 | 继承四种面板的交互与 `useCountdown` 倒计时语义；MFA/二维码面板本期不接线 |

---

## 5. 异常与安全场景处理

| 场景 | 处理策略 | 安全设计说明 |
|---|---|---|
| 凭证校验失败 | 仅 `CloudBaseSdkError.code ∈ {INVALID_CREDENTIALS, AUTH_LOGIN_FAILED}` 才上报封禁计数；网络/系统错误不计数 | 避免把正常用户误封 30 分钟；错误文案不区分"用户不存在"与"密码错误" |
| 令牌过期 / 401 | `sessionCheck` 探测 + 幂等重试一次；失效则清会话、SDK signOut、跳登录 | 重试有单例锁，防止并发请求把刚恢复的会话踢掉；跳转目标同源校验防开放重定向 |
| 并发登录 | 默认多端并存：每次登录生成新 sid（防会话固定）；登录成功清失败计数 | 单端顶号列为开放问题；需处理同账号并发换票的请求去重（`requestId`） |
| 权限越权 | 服务端每个 `admin.*` 端点校验 `permissionKeys`；前端 `permissionLoader` 仅体验控制 | 越权返回 403；资源不存在返回 404，避免泄露资源存在性；权限缓存失败 fail-closed 返回 `[]` |
| CSRF | 写操作校验 `X-CSRF-Token === HMAC(sid, secret)`，`timingSafeEqual` 比较 | 生产缺 `CSRF_TOKEN_SECRET` 时模块加载期 fail-fast，禁止空密钥降级 |
| 封禁计数 | IP 5min/10 次、账号 5min/5 次，封 30min；按 `FORBIDDEN=40300` 判定而非中文文案 | 作用域主键须规范化为 `[A-Za-z0-9_-]`，禁止冒号等分隔符直接拼进文档 ID（否则数据库 SDK 拒绝写入且被误判为熔断） |
| 限流 | 登录/失败上报 30 次/min/IP，全局 100 次/min；429 带 `retryAfterSeconds` | 令牌桶复用 runtime，避免固定间隔引发流量洪峰 |
| 异常吞没 | 禁止 `catch {}` 静默降级；区分"熔断打开"与"存储异常"，异常原因可观测 | 与全局规范一致：降级只在预期条件触发 |
| 敏感信息 | 日志脱敏 token/密码/设备原始特征；设备指纹仅存 SHA-256 摘要 | API Key / 数据库凭证仅走云函数环境变量，前端零硬编码 |

---

## 6. 配置项与环境差异

| 配置 | 来源 | 本地开发 | 测试 / CI | 生产 |
|---|---|---|---|---|
| `CLOUDBASE_ENV_ID` | `.env`，注入前端 | 真实测试环境 ID | 独立测试环境 | 生产环境 ID |
| `VITE_PUBLISHABLE_KEY` | `.env.local`，注入前端 | 环境 publishable key（公开凭证） | 对应环境 publishable key | 对应环境 publishable key |
| `VITE_API_BASE` / `VITE_API_URL` | `.env` | `/api`，Vite 代理到 `{env}.service.tcloudbase.com` 并去掉 `/api` 前缀命中 `/auth`、`/options` 网关路由 | 同本地 | 同源 `/api` 或跨域域名 |
| `CLOUDBASE_APIKEY` | 云函数环境变量 | 真实环境 API Key | CI 注入 | 服务端 API Key（`service_role`），用于网关核验、文档库与 PG RPC |
| `CSRF_TOKEN_SECRET` | 云函数环境变量 | 本地测试值 | CI 注入 | 强随机值，缺失即启动失败 |
| `AUTH_SESSION_KEY` | 云函数环境变量 | 本地测试值 | CI 注入 | 强随机值，用于会话令牌派生 |
| `SESSION_TTL_DAYS` | 云函数环境变量 | 30（默认） | 30 | 30，滑动续期阈值 15 |
| `BLOCK_*` 阈值 | 云函数环境变量 | 可放宽调试 | 默认 | IP 10 / 账号 5，封禁 30min |
| `OPTIONS_ENCRYPTION_KEY` | 云函数环境变量 | 与 Options 共用 | 注入 | 缺失时拒绝写 secret |

**跨站部署差异**：同源用 `SameSite=Strict`；若前端与网关跨站（独立域名），需切 `SameSite=None; Secure`，同时必须在 `AUTH_CORS_ORIGINS` 配置精确来源白名单（禁止 `*`），并在网关启用凭证传递；`/auth/refresh` 额外校验 `Origin` 白名单与 `application/json` 以阻断跨站表单 CSRF。未配置 `CLOUDBASE_ENV_ID` 时，框架页面仍渲染但 `useCloudBaseReady()` 为未就绪，登录页提示不可用——该降级行为必须保留。

---

## 7. 分阶段实施步骤与验证要点

| 阶段 | 交付物 | 验证要点（逐项列出，不只看汇总） |
|---|---|---|
| **P0 验签路径 + 契约冻结** | 0.1 节验签路径定案与可行性验证；`packages/contracts`（api-response / auth / permission / endpoints） | ① 验签路径在云函数环境实测能校验 token 并取 uid；② `pnpm typecheck` 通过；③ 端点常量与前端现有路径逐条比对一致；④ 权限码唯一性断言。**验签未通过则本阶段不结束，P2 以后不启动** |
| **P1 SDK 差异核实** | 修正 `Login.tsx` 的 `signInWithPassword` / `getAccessToken` / `currentUser` 调用 | ① 对照 SDK 3.11.3 实际类型签名；② 换票请求能取到非空 Bearer token；③ `uid` 解析兼容 `uid/user_id/id` |
| **P2 后端 session/CSRF** | `cloudfunctions/auth` 的 session、csrf、response、scope、verify | ① 换票成功返回 `LoginResult`，Cookie 含 HttpOnly/Secure/SameSite；② CSRF 缺失/错误写操作被 403；③ 会话过期被拒；④ 伪造 token 被拒；⑤ 滑动续期在 TTL<15d 时刷新 Cookie |
| **P3 登录方式补齐** | 密码 + OTP + OAuth 三个 hook 与面板、设备指纹、失败上报 | ① 密码登录成功；② OTP 发码 60s 冷却生效；③ OAuth 跳转 URL 同源校验；④ 仅凭证类错误计入封禁；⑤ 达阈值返回 `FORBIDDEN` 并进入倒计时 |
| **P4 守卫恢复** | `guards.ts` 会话探测 + 权限校验，401 幂等重试 | ① 未登录访问受保护路由跳 `/login?redirect_to=`；② 无权限跳 `/403`；③ 401 后会话有效时原请求仅重试一次并成功；④ 会话失效后跳登录；⑤ 侧边栏按 `permissionKeys` 正确过滤 |
| **P5 登出与联动** | 登出、改密/删用户吊销会话、清权限缓存 | ① 登出后 Cookie 过期且旧 sid 不可用；② 改密后其他会话失效；③ 重复登出幂等成功 |
| **P6 安全与门禁** | 负向测试、安全自检表、文档更新 | ① 越权 403 / 资源不存在 404；② 开放重定向 URL 回退首页；③ 并发 401 不重复踢出；④ 封禁记录 ID 无非法字符；⑤ `pnpm lint` / `pnpm test` / `pnpm build` 全部通过；⑥ `docs/apps-framework.md` 更新鉴权状态 |

每阶段验证以"单项通过/失败"逐条记录，不用"全部通过"代替细节。

---

## 8. 关键决策与开放问题

| 问题 | 建议 |
|---|---|
| 服务端验签路径 | 已定案：路径 A（见 0.1 节）。P0 落地 `lib/verify.ts` 并通过负向测试；残留风险是 uid 泄露面，需在实现时评估是否追加防护 |
| 两套包络是否统一 | 本期不统一：Auth 用 `code===0`、Options 用六字段，各自与既有前端对齐；统一化另立重构项 |
| 是否引入 refresh token | 已落地（2026-12-22）：双 HttpOnly Cookie + 一次性轮换，见第 2.4 节与 `docs/auth-security-checklist.md` 第 6 节 |
| 是否单端顶号 | 本期多端并存；如需单端，按 uid 限制活跃会话数并在新登录时 `revokeUserSessions(uid)` |
| MFA / 二维码登录 | 前端面板已存在但后端无路由；待密码/OTP/OAuth 闭环后单独立项 |
| `SessionContext` 命名 | README 提到但仓库无此类型；建议以 `AuthScope`（后端）+ `SessionUser`（前端）落契约，不新增冗余 Context |
| 契约包落点 | 与 Options 后端最终落点（cloudbaseone）协调，避免本仓库与 cloudbaseone 各存一份契约 |
