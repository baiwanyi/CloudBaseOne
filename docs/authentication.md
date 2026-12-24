# 用户认证规范（Authentication）

| 元数据 | 值 |
|---|---|
| 状态 | 已实施 |
| 版本 | 1.1.0 |
| 日期 | 2026-12-23 |
| 范围 | `cloudfunctions/auth/`、`apps/src/pages/Auth/`、`apps/src/services/auth.service.ts`、`apps/src/cloudbase/`、`packages/fn/session-auth.ts`、`packages/http/http-client.ts`、`packages/contracts/` |
| 事实来源 | 以实际代码为准；冲突时按 [docs/index.md](./index.md)「文档与代码一致性约定」同步修订 |

> 文中「必须 / 禁止 / 应当 / 可以」按 RFC 2119 语义解释；关键条款后以 `（依据：<代码位置>）` 标注。

---

## 1. 机制概览

本项目采用「SDK 登录 → 服务端换票 → HttpOnly Cookie 会话 → RBAC 守卫」的认证机制：

- **身份源**：CloudBase Auth（GoTrue，`@cloudbase/js-sdk` `4.1.0-beta.4`），前端 `persistence: 'none'` + 内存凭证存储。
- **服务端验签**：解码 JWT 时窗 → 查询票据撤销指纹 → 收集候选 uid（`uid`/`sub`/`user_id` 去重）逐个以用户 `access_token` 调 `/auth/v1/user/me` 复核，网关返回的权威 uid 命中即通过，异常 fail-closed（依据：`cloudfunctions/auth/lib/verify.ts`、`admin-verifier.ts`）。
- **会话载体**：HttpOnly `wbo_sid`（`sid` 由 `AUTH_SESSION_KEY` 派生 32 字节随机串，2 小时滑动续期 + 30 天绝对寿命）与 HttpOnly `wbo_refresh`（30 天、一次性 CAS 轮换、家族撤销）；有效期与 CloudBase [Token 管理](https://docs.cloudbase.net/authentication-v2/auth/token.md) 默认策略对齐：Access Token 2 小时、Refresh Token 30 天、最大会话数 1（业务侧单端顶号保证）。
- **CSRF**：`X-CSRF-Token = HMAC(CSRF_TOKEN_SECRET, "csrf:" + sid)`，前端存 sessionStorage；业务云函数按同一算法校验。
- **权限**：`cbos.users` / `cbos.roles` / `cbos.permissions` 经 `auth_dir_*` RPC 实时查询；前端 `permissionLoader` 体验控制，业务云函数按权限码精确匹配（依据：`packages/fn/session-auth.ts`、`apps/src/cloudbase/guards.ts`）。

| 术语 | 含义 |
|---|---|
| `sid` | 业务会话标识，承载于 `wbo_sid` Cookie |
| 家族（family） | 同一次登录衍生、共享 `familyId` 与绝对到期时间的刷新令牌链 |
| `passwordChangedAt` | 建会话时记录的 `cbos.users.password_changed_at`（毫秒），用于改密强核验与令牌换票校验 |
| 密码变更时间 | `cbos.users.password_changed_at`；改密联动成功时由 `auth_dir_mark_password_changed` 写入服务端时间 |
| V4 包络 | 统一响应 `{code?, message?, result?, requestId}` |

---

## 2. 核心流程

### 2.1 登录换票

```mermaid
sequenceDiagram
    participant F as 前端 useLogin
    participant S as CloudBase Auth SDK
    participant A as POST /auth/cloudbase/login
    participant G as 网关 /auth/v1/user/me
    participant D as 文档库 / PG RPC
    F->>S: 手机号密码 / 邮箱 OTP / 短信 OTP / OAuth
    S-->>F: access_token + uid
    F->>A: Bearer + {uid, provider, email?, username?, deviceFingerprint?}
    A->>D: 全局与 IP 限流、票据撤销查询
    A->>G: Bearer 复核 uid 与资料
    A->>A: 解码 uid 与请求 uid 一致 + 封禁闸门
    A->>D: ensureUser 幂等建号 + 建会话 sid
    A-->>F: LoginResult + Set-Cookie wbo_sid（开启刷新时加 wbo_refresh）
    F->>F: setCsrfToken + setUserInfo → 同源跳转
```

- 登录成功时按 uid 吊销该用户全部旧会话与刷新令牌（单端顶号），并记录当前 `password_changed_at` 作为会话基线（依据：`routes.ts` 登录处理器）。
- 所有写端点（登录、本地登录、刷新、登出、改密、失败上报）要求 `application/json` 内容类型；跨站请求还须命中 `AUTH_CORS_ORIGINS` 精确白名单（依据：`routes.ts` `rejectUntrustedWrite` / 刷新处理器）。
- `provider` 按登录方式白名单校验后写入会话；成功登录日志的 username 取自服务端网关资料，不采用请求体邮箱。
- 换票与改密验 token 时要求 access_token 的 `iat >= floor(password_changed_at / 1000)`，改密前签发的旧令牌不可再换票（依据：`index.ts` verifier、`lib/verify.ts`）。
- `provider` 仅为客户端上报的记录字段，不校验枚举、不参与鉴权；`deviceFingerprint` 后端当前不读取、不存储（依据：`cloudfunctions/auth/routes.ts:117-180`）。
- `sdkAccessToken` 只在换票与改密联动请求中以 Bearer 出现，禁止前端缓存（依据：`apps/src/services/auth.service.ts:38-44`）。

### 2.2 刷新轮换与登出

- `/auth/refresh`（需 `REFRESH_ENABLED=true`，前端 `VITE_REFRESH_ENABLED` 须同值）经 CAS 原子消费 `wbo_refresh`，轮换时撤销旧会话、沿用家族绝对寿命；仅当令牌摘要匹配且该令牌已被消费（重放）时触发 `revokeRefreshTokensByFamily` 吊销整族；伪造 jti 不会吊销合法家族（依据：`lib/refresh.ts`、`routes.ts`）。
- `/auth/logout` 校验 CSRF 后将 `sid` 置 `revoked:true`（非物理删除），撤销当前 Bearer 指纹（仅 `sidDoc` 存在时），仅在 refresh 令牌摘要匹配且归属当前会话用户时吊销刷新家族并标记消费，下发过期双 Cookie；无会话时幂等成功（依据：`routes.ts`）。

### 2.3 会话探测与 401 恢复

- `authLoader` / `permissionLoader` 合并并发探测 `GET /auth/session`，未认证跳 `/auth/login?redirect_to=`，无权限跳 `/403`（依据：`apps/src/cloudbase/guards.ts`）。
- 401 恢复链：`authService.refresh()` → `authService.sessionCheck()`，两处裸 fetch 均带 5s 超时；成功则回填会话并幂等重试一次，失败则 `logoutSilently()` 同步撤销服务端会话再 `clearAuth()`（依据：`apps/src/main.tsx:29-66`、`packages/http/http-client.ts:131-199`）。
- `useIdleTimeout` 15 分钟无真实交互后自动登出并跳转登录页（依据：`apps/src/pages/Auth/hook/useIdleTimeout.ts:15-99`）。

### 2.4 自助注册与角色分配

- 浏览器端注册：`/auth/register` 页面经 `useRegister` 调用 CloudBase Auth `signUp`（邮箱 + 12-256 位密码）；返回 `session` 时直接换票，返回 `verifyOtp` 闭包时输入邮箱验证码后换票（依据：`apps/src/pages/Auth/RegisterPage.tsx`、`apps/src/pages/Auth/hook/useRegister.ts`、`apps/src/cloudbase/auth.ts`）。
- 本地账号自助注册：`POST /auth/local/register` 要求 JSON 内容类型与跨站 Origin 白名单，按 IP 限流，用户名须通过 `assertUsername` 白名单、密码 8-256 位；重名返回 `409 CONFLICT`，不自动建立会话（依据：`routes.ts`、`lib/local-auth.ts`）。
- 角色分配：`POST /auth/admin/role` 要求有效会话、CSRF、`user:manage` 权限与按操作者限流；请求体 `{ uid, role }`，不允许修改当前登录账号自身角色；经 `auth_dir_update_user_role` 校验目标用户与角色存在后更新 `cbos.users.role_key` 并输出 info 级审计摘要（依据：`routes.ts`、`lib/pg-directory.ts`、全新建库 `packages/database/schema/0004_auth_rpc.sql`、增量 `0010_auth_role_manage.sql`）。
- 自助注册账号登录时 `ensureUser` 建号 `role_key` 为 `NULL`，回退普通 `user` 角色、无管理权限；`user:manage` 仅授予 `admin` 角色。

### 2.5 改密联动

- 改密成功后客户端先调用 `POST /auth/password`（携带会话 Cookie、CSRF 与同 uid SDK Bearer），再清理本地会话与 CSRF；按 uid 限流（5 次/窗口），以 info 级输出 `requestId`、`uidPrefix`、`enforced`、`allowed` 脱敏审计（依据：`apps/src/pages/Auth/hook/useChangePassword.ts`、`routes.ts`）。
- 网关 `password_changed_at` 可用且会话存在基线时要求 `current > baseline`，否则 401（不再使用 `updated_at` 兜底）；字段缺失维持 Bearer + CSRF + uid 校验。成功后先经 `auth_dir_mark_password_changed` 写入 `cbos.users.password_changed_at`，再撤销当前 Bearer 指纹、`revokeByUid` 与 `revokeRefreshTokensByUid` 吊销全端会话与刷新令牌。

---

## 3. 接口

### 3.1 通用约定

- 成功 `{ requestId, result }`（无 `code`，`result: null` 亦成功）；失败 `{ requestId, code, message }`（无 `result`）；客户端以 `result` 键存在与否判定成败（依据：`cloudfunctionone/packages/runtime/src/shared/envelope.ts`、`packages/http/api-response.ts:22-33`）。
- 部分业务拒绝沿用 HTTP 200 + `code`，客户端须以 `code` 判定；429 文案含 `retryAfterSeconds`，响应未设置 `Retry-After` 头。
- 所有安全响应头由框架 `DEFAULT_SECURITY_HEADERS` 统一输出；同源请求前缀 `/api`。

### 3.2 OpenAPI 3.1

```yaml
openapi: 3.1.0
info:
  title: CloudBase One Authentication API
  version: 1.1.0
servers:
  - url: /api
security:
  - {}
paths:
  /auth/cloudbase/login:
    post:
      summary: SDK 访问令牌换业务会话
      security: [{ bearerAuth: [] }]
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [uid, provider]
              properties:
                uid: { type: string, minLength: 1 }
                provider: { type: string, minLength: 1 }
                email: { type: string }
                username: { type: string }
                deviceFingerprint: { type: string }
      responses:
        '200':
          description: 成功，result 为 LoginResult
          headers:
            Set-Cookie: { schema: { type: array, items: { type: string } } }
          content: { application/json: { schema: { $ref: '#/components/schemas/V4Success' } } }
        '401': { $ref: '#/components/responses/Fail' }
        '403': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
        '503': { $ref: '#/components/responses/Fail' }
  /auth/login/failure:
    post:
      summary: 登录失败上报（仅按 IP 计数）
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [username]
              properties:
                username: { type: string, minLength: 1 }
                deviceFingerprint: { type: string }
                provider: { type: string }
      responses:
        '200': { description: "成功 result 为 { ok: true }；触发或处于封禁返回 FORBIDDEN 业务码" }
        '429': { $ref: '#/components/responses/Fail' }
  /auth/local/login:
    post:
      summary: 本地用户名密码登录（无前端入口）
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [username, password]
              properties:
                username: { type: string, minLength: 1 }
                password: { type: string, minLength: 1 }
      responses:
        '200': { description: 成功或 BAD_REQUEST / FORBIDDEN }
        '401': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
  /auth/refresh:
    post:
      summary: 一次性刷新令牌轮换（默认关闭）
      security: [{ refreshCookie: [] }]
      parameters:
        - in: header
          name: content-type
          required: true
          schema: { type: string, pattern: 'application/json' }
      responses:
        '200': { description: 成功，result 为 RefreshResult，下发双新 Cookie }
        '401': { $ref: '#/components/responses/Fail' }
        '403': { $ref: '#/components/responses/Fail' }
        '404': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
  /auth/session:
    get:
      summary: 会话探测并按需续期
      security: [{ sessionCookie: [] }]
      responses:
        '200': { description: 已认证返回 SessionState，否则 result=null }
        '429': { $ref: '#/components/responses/Fail' }
  /auth/logout:
    post:
      summary: 撤销会话与刷新家族并下发过期 Cookie
      security: [{ sessionCookie: [], csrfHeader: [] }]
      responses:
        '200': { description: "幂等成功，result={ok:true}" }
        '403': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
  /auth/password:
    post:
      summary: 改密后全端会话吊销
      security: [{ sessionCookie: [], csrfHeader: [], bearerAuth: [] }]
      responses:
        '200': { description: "吊销成功，result={ok:true}" }
        '401': { $ref: '#/components/responses/Fail' }
        '403': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
components:
  securitySchemes:
    bearerAuth: { type: http, scheme: bearer }
    sessionCookie: { type: apiKey, in: cookie, name: wbo_sid }
    refreshCookie: { type: apiKey, in: cookie, name: wbo_refresh }
    csrfHeader: { type: apiKey, in: header, name: X-CSRF-Token }
  responses:
    Fail:
      description: 失败包络
      content: { application/json: { schema: { $ref: '#/components/schemas/V4Error' } } }
  schemas:
    V4Success:
      type: object
      required: [requestId, result]
      properties:
        requestId: { type: string }
        result: { description: LoginResult / RefreshResult / SessionState / LoginFailureResult / null }
    V4Error:
      type: object
      required: [requestId, code, message]
      properties:
        requestId: { type: string }
        code: { type: string }
        message: { type: string }
```

### 3.3 错误码

| code | 典型状态 | 触发场景 |
|---|---|---|
| `BAD_REQUEST` | 200 / 400 | 缺少必填字段、JSON 解析失败 |
| `UNAUTHORIZED` | 401 | Bearer 无效、验签 uid 不一致、会话/刷新令牌失效、未检测到密码变更 |
| `FORBIDDEN` | 403 / 200 | IP/账号封禁、CSRF 失败、跨站来源非法、刷新非 JSON、失败上报达阈值（200） |
| `NOT_FOUND` / `METHOD_NOT_ALLOWED` | 404 / 405 | 路由未命中 / 方法不允许 / 刷新端点未开启 |
| `RATE_LIMITED` | 429 | 全局、端点或按 uid 限流超限 |
| `SERVICE_UNAVAILABLE` | 503 | 来源 IP 不可识别、限流或票据撤销存储异常 |
| `INTERNAL_ERROR` | 500 | 未处理异常，仅回固定文案 |

---

## 4. 数据与存储

| 集合 | 主键 | 关键字段 | TTL |
|---|---|---|---|
| `auth_sessions` | `sid` | `uid`、`provider`、`createdAt`、`expiresAt`、`absoluteExpiresAt`、`lastSeenAt`、`revoked`、`passwordChangedAt` | `expiresAt + 24h` |
| `login_blocks` | `<dimension>_<sha256>` | `dimension`、`key`、`count`、`windowStart`、`lockedUntil` | `max(lockedUntil, now + window) + 24h` |
| `auth_rate_windows` | `<sha256>` | `key`、`count`、`windowStart`、`windowMs` | `windowStart + windowMs + 60s` |
| `auth_revoked_tickets` | `sha256(access_token)` | `fingerprint`、`uid`、`reason`、`revokedAt` | `revokedAt + 24h` |
| `auth_refresh_tokens` | `jti` | `uid`、`tokenHash`、`familyId`、`sessionId`、`expiresAt`、`absoluteExpiresAt`、`revoked` | `expiresAt + 60s` |
| `auth_local_users` | `username` | `uid`、`passwordHash`（scrypt）、`email`、`nickname`、`avatar` | 无 |

契约 DTO 位于 `packages/contracts/auth.ts`（`AuthUser`、`LoginResult`、`RefreshResult`、`SessionState`、`LoginFailureResult`；`LoginResult` 不含 `sessionId`）。权限码位于 `packages/contracts/permission.ts`：`options:read`、`options:update`、`content:read`、`content:update`、`log:read`、`user:manage`；`admin` 角色取权限字典全量（依据：`cloudfunctions/auth/lib/user-directory.ts`、`packages/database/schema/0001_auth_domain.sql`、`packages/database/schema/0004_auth_rpc.sql`；增量见 `packages/database/migrations/0010_auth_role_manage.sql`）。`cbos.users.password_changed_at` 已包含在 `packages/database/schema/0001_auth_domain.sql` 建表定义中（增量见 `0009_auth_password_changed.sql`）。

---

## 5. 安全约束

- **令牌与会话**：凭据仅存 HttpOnly Cookie；sid 与刷新令牌为 CSPRNG 派生；刷新令牌库内只存 sha256 摘要；滑动续期受绝对寿命钳制；拒绝与撤销异常 fail-closed 返回 503（依据：`lib/session.ts`、`lib/refresh.ts`、`lib/ticket-revoke.ts`）。
- **CSRF 与跨站**：写请求校验 `X-CSRF-Token`（恒定时间比较）；全部写端点校验 `application/json` 与跨站 Origin 白名单，CORS 命中时下发 `Access-Control-Allow-Credentials: true`；跨站需 `SameSite=None; Secure` + `AUTH_CORS_ORIGINS` 精确白名单（依据：`lib/session.ts`、`routes.ts` `rejectUntrustedWrite`）。
- **限流与封禁**：CAS 原子计数，作用域键为 sha256 无损摘要；全局 100 次/窗口（默认 60s）包裹全部端点，登录类按 IP 30 次/窗口，本地登录失败同时累计 IP 与本地登录用户名两个维度，`/auth/cloudbase/login` 仅按 IP 封禁且不受本地用户名封禁影响；`/auth/login/failure` 成功 `result={ok:true}`，触发或处于封禁返回 `FORBIDDEN` 业务码；`/auth/password` 按 uid 5 次/窗口；封禁期内不再累计或延长；来源 IP 不可识别或存储异常返回 503（依据：`lib/rate-limit.ts`、`lib/lockout.ts`、`routes.ts`）。
- **输入与本地身份源**：换票要求验签 uid 与请求 uid 严格一致、uid/provider 非空且令牌长度受控；本地用户名正则 `^(?!.*\.\.)[A-Za-z0-9._@-]{1,64}$`；密码仅以 scrypt 自描述哈希落库，不存在用户执行等代价假校验且与密码错误同返回 null；前端改密新密码 ≥12 位（依据：`lib/verify.ts`、`lib/local-auth.ts`、`apps/src/pages/Auth/hook/useChangePassword.ts:26-30`）。
- **日志与敏感信息**：仅输出 `uidPrefix` / 摘要前 8 位 / `requestId`；改密审计以 info 级输出；禁止序列化 token 与用户档案（依据：`lib/response.ts:53-73`、`routes.ts:391-397`）。
- **当前未实施 / 已知偏差**：MFA、扫码登录均未实施；邮箱/短信 OTP 登录仍按 `result.data.verifyOtp` 闭包实现，与当前 v4 SDK 的 `verifyOtp` 独立调用契约需在端侧核实（依据：`apps/src/cloudbase/auth.ts`）。

---

## 6. 配置

以 `cloudfunctions/auth/lib/config.ts` 与 `function.config.ts` 为唯一来源；未列入 `function.config.ts` 的变量即使写入 `.env` 也不会注入云端产物。

| 配置 | 归属 | 默认值 | 说明 |
|---|---|---|---|
| `CLOUDBASE_ENV_ID` | 必填 `envKeys` | 无 | 环境 ID，注入前端与云函数 |
| `CLOUDBASE_APIKEY` | 必填 `envKeys` | 无 | 服务端 API Key（`service_role`） |
| `AUTH_SESSION_KEY` | 必填 `envKeys` | 无 | 32 字节 base64，用于 sid HMAC 派生 |
| `CSRF_TOKEN_SECRET` | 必填 `envKeys` | 无 | CSRF 签名密钥，三云函数须同值 |
| `VITE_PUBLISHABLE_KEY` | `.env.local` | 无 | 前端 SDK publishable key |
| `VITE_API_BASE` / `VITE_API_URL` | `.env` | `/api` | 网关路径前缀 / 跨域域名 |
| `SESSION_TTL_SECONDS` | 可选 | 7200 | 滑动续期 TTL，对齐 Access Token 2 小时 |
| `ABSOLUTE_SESSION_TTL_SECONDS` | 可选 | 2592000 | 会话与刷新家族绝对寿命，对齐 Refresh Token 30 天 |
| `RENEW_THRESHOLD_SECONDS` | 可选 | 3600 | 低于此剩余 TTL 时续期 |
| `REFRESH_ENABLED` / `VITE_REFRESH_ENABLED` | 可选 | `true` | 开启 `/auth/refresh` 及前端 401 恢复链刷新，两处须一致 |
| `REFRESH_TTL_SECONDS` | 可选 | 2592000 | 刷新令牌有效期，对齐 Refresh Token 30 天 |
| `BLOCK_WINDOW_SECONDS` / `BLOCK_DURATION_SECONDS` | 可选 | 300 / 1800 | 封禁窗口与时长 |
| `MAX_IP_FAILURES` / `MAX_USER_FAILURES` | 可选 | 10 / 5 | 失败阈值 |
| `RATE_LIMIT_WINDOW_SECONDS` / `LOGIN_RATE_LIMIT` / `GLOBAL_RATE_LIMIT` | 可选 | 60 / 30 / 100 | 限流窗口与阈值 |
| `AUTH_CORS_ORIGINS` | 可选 | 空 | 逗号分隔精确来源白名单；含 `*` 构造期拒绝 |
| `CLOUDBASE_REGION` | 可选 | 无 | 云函数地域；前端固定 `ap-shanghai` |

跨站部署必须配置 `AUTH_CORS_ORIGINS` 精确白名单并启用 HTTPS；未配置 `CLOUDBASE_ENV_ID` 时框架页面仍渲染、`useCloudBaseReady()` 未就绪、登录页提示不可用。

---

## 7. 运维与验证

### 7.1 托管注册与角色授予

1. 在 CloudBase Auth 控制台创建用户（邮箱或手机号 + 密码）并开启对应登录方式。
2. 首次登录经 `/auth/cloudbase/login` 换票时，`ensureUser` 通过 `auth_dir_ensure_user` 幂等写入 `cbos.users`，`role_key` 为 `NULL`，回退 `user` 角色、无管理权限。
3. 管理员将 `cbos.users.role_key` 设为 `admin`（权限字典全量）或自定义角色（在 `cbos.roles.permissions` JSONB 配置权限码）。
4. 权限经 `/auth/session` 与业务云函数实时 RPC 查询生效，无需清缓存。

### 7.2 依赖与回归

三仓统一锁定 `@cloudbase/js-sdk` `4.1.0-beta.4`。升级回归清单：统一升级锁文件 → `pnpm typecheck` / `lint` / `test` / `build` / `cloudbase:build` → 认证端到端回归（换票、会话探测、刷新轮换、登出家族吊销、改密强核验、限流与封禁 CAS、TTL）→ 四类成因复查（默认接入模式、生产错误码判定、限流异常区分、日志采集级别）。

### 7.3 验证结果

`pnpm typecheck`、`pnpm lint`、`pnpm test`（23 文件 248 项）、`pnpm build`、`pnpm cloudbase:build` 均通过；2026-12-17 完成线上换票/会话/登出端到端验证。

---

## 8. 代码索引

```text
cloudfunctions/auth/
├─ index.ts / function.config.ts / route-path.ts / routes.ts
├─ middleware/context.ts
└─ lib/  admin-verifier / cloud-user-info / config / doc-store / local-auth /
         lockout / pg-directory / rate-limit / refresh / response / session /
         store / ticket-revoke / user-directory / verify

apps/src/  pages/Auth/（LoginPage.tsx + RegisterPage.tsx + Auth.types.ts + hook/ + layout/ + block/）、auth/、cloudbase/、
           services/auth.service.ts、utils/（request / api-response / token-store）、main.tsx
packages/  http/http-client.ts、fn/session-auth.ts、contracts/
__tests__/ auth / routes / verify / admin-verifier / rate-limit / refresh /
           ticket-revoke / local-auth / session-auth / user-directory 等
```

文档与代码冲突时以代码为准并按 [docs/index.md](./index.md) 同步修订。
