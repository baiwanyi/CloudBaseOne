# 安全开发规范

| 项 | 值 |
| --- | --- |
| 状态 | 生效 |
| 版本 | 2.0.0 |
| 日期 | 2026-12-24 |
| 适用范围 | `cloudbaseone` 前端 SPA、5 个云函数与共享包 |
| 事实来源 | 本仓库源码；代码与文档冲突时以代码实际实现为准并同步修订文档 |
| 需求等级 | RFC 2119：必须（MUST）、禁止（MUST NOT）、应当（SHOULD）、可以（MAY） |

---

## 目录

- [1. 概述与安全边界](#1-概述与安全边界)
- [2. 认证与会话](#2-认证与会话)
- [3. 鉴权与权限](#3-鉴权与权限)
- [4. 限流与防滥用](#4-限流与防滥用)
- [5. 安全响应头与 CSP](#5-安全响应头与-csp)
- [6. 密钥与环境配置](#6-密钥与环境配置)
- [7. 输入校验与注入防护](#7-输入校验与注入防护)
- [8. 日志与脱敏](#8-日志与脱敏)
- [9. 前端渲染与设备指纹](#9-前端渲染与设备指纹)
- [10. 未实现项事实表](#10-未实现项事实表)
- [11. 安全设计说明与自检](#11-安全设计说明与自检)

---

## 1. 概述与安全边界

```mermaid
flowchart LR
    B["浏览器 SPA"] -->|"HTTPS + wbo_sid / wbo_refresh HttpOnly Cookie<br/>x-csrf-token"| G["CloudBase HTTP 网关"]
    G --> F["cloudfunctions/* defineFunction"]
    F --> V["HttpGuard 守卫链<br/>CIDR / JSON / 限流 / 身份权限 / 租户"]
    V --> D["CloudBase 文档库 + PostgreSQL RPC/RLS"]
    B -->|"仅认证与媒体上传"| SDK["@cloudbase/js-sdk"]
```

| 信任边界 | 现行控制 |
| --- | --- |
| 浏览器 ↔ 网关 | 生产构建 CSP meta、HttpOnly/Secure Cookie、CSRF Token、精确来源白名单 |
| 网关 ↔ 云函数 | `DEFAULT_SECURITY_HEADERS`、CIDR 白名单、Content-Type/Origin 校验、令牌桶与 CAS 滑动窗口 |
| 云函数 ↔ 数据 | 会话身份 + 权限码、固定 `tenantId`、RPC 命名参数、RLS、密钥 fail-fast |
| 日志输出 | 递归脱敏、控制字符清洗、info 级单行摘要、错误响应不回显堆栈 |

---

## 2. 认证与会话

### 2.1 前端登录链路

`apps/src/cloudbase/provider.tsx:25-37` 以 `authMode: 'cloudbase'`、`endPointMode: 'GATEWAY'`、`persistence: 'none'` 初始化 SDK。`apps/src/cloudbase/auth.ts:29-79` 封装 `signInWithPassword`、`signUp`、`signInWithOtp`、`signInWithOAuth`、`getSession`、`signOut`、`verifyOtp`、`reauthenticate`、`resetPasswordForEmail`、`updateUser`。

`apps/src/pages/Auth/hook/useLogin.ts:174-463` 编排密码登录、邮箱/短信 OTP 与 OAuth；`finishLogin`（:213-228）调用 `authService.cloudbaseLogin`（`apps/src/services/auth.service.ts:59-118`，Bearer 仅出现一次），成功后写 `setCsrfToken` 与 `setUserInfo`。OAuth 回调经 `apps/src/cloudbase/OAuthSessionBridge.tsx:26-66` 校验 `state` 一致并用 `safeRedirectTarget` 拒绝 `//`、反斜杠与控制字符，防开放重定向。

401 恢复链：`packages/http/http-client.ts:136-199` 与 `apps/src/main.tsx:29-66` 先尝试 `refresh()` 轮换，再 `sessionCheck()`；确认未认证才清理本地会话，网络错误或 5xx 不清理。空闲超时 15 分钟自动登出并提前 60 秒告警（`apps/src/pages/Auth/hook/useIdleTimeout.ts:17-50`）。前端 `sessionStorage` 仅缓存白名单字段 `['uid','nickname','avatar','role','permissionKeys']`（`apps/src/cloudbase/session.ts:8-9,43-58`），`apps/src/utils/token-store.ts:1-26` 仅存 CSRF Token，不存任何票据。

### 2.2 换票与平台核验

`cloudfunctions/auth/routes.ts:210-271` 要求 `Authorization: Bearer <SDK access_token>` 且解码 uid 与请求体 `uid` 一致，登录成功后 `store.revokeByUid` 与 `revokeRefreshTokensByUid` 实现单端顶号。

`cloudfunctions/auth/lib/verify.ts:1-5,103-123` 明确**不验证 JWT 签名（平台不公开 JWKS），以按 uid 平台核验作等效信任**：解码 `uid`/`sub`/`user_id`，校验 `exp` 未过期、`iat` 在近 7 天内且非未来、令牌长度上限 8192，检查撤销黑名单，再调用 `UidVerifier`。`cloudfunctions/auth/lib/admin-verifier.ts:84-114` 以 Bearer token 请求 `https://${envId}.api.tcloudbasegateway.com/auth/v1/user/me?client_id=...`（`AbortSignal.timeout(5000)`），要求响应 uid 严格一致；5xx/超时抛 `AuthStorageError` 映射 503，其余 fail-closed 返回 null。

### 2.3 Cookie、CSRF 与刷新令牌

`cloudfunctions/auth/lib/session.ts:11-53`：

| 项 | 实现 |
| --- | --- |
| Cookie 名 | `wbo_sid`、`wbo_refresh` |
| 属性 | 恒带 `HttpOnly`、`Secure`、`Path=/`；同源 `SameSite=Strict`，跨站 `SameSite=None` |
| 会话 ID | `hmacSha256Hex(config.sessionKey, generateSid())`（:100）；滑动续期不突破 `absoluteExpiresAt`（:121-137） |
| CSRF | `hmacSha256Hex(config.csrfSecret, 'csrf:' + sid)`，用 `isEqualDigest` 常量时间校验（:26-34） |

刷新令牌明文只存于 HttpOnly Cookie，库内仅存 `sha256Hex(token)`，CAS 原子消费；检测到已消费令牌重放时吊销整个家族（`cloudfunctions/auth/lib/refresh.ts:29-80`、`routes.ts:199-208,463-468`）。票据撤销黑名单仅存 sha256 指纹，内存 TTL 缓存 60s / 500 条（`cloudfunctions/auth/lib/ticket-revoke.ts:16-50`）。

### 2.4 本地身份源

`cloudfunctions/auth/lib/local-auth.ts:6-25,64-148` 使用 Node `scrypt`（`N=32768, r=8, p=1, keylen=64, salt=16B`）+ `timingSafeEqual`；用户名白名单 `/^(?!.*\.\.)[A-Za-z0-9._@-]{1,64}$/u`；用户不存在时执行等代价 `DUMMY_PASSWORD_HASH` 假校验防用户名枚举；`toPublicUser` 显式剔除 `passwordHash`。

---

## 3. 鉴权与权限

### 3.1 守卫组合

鉴权基于 `cloudfunctionone/runtime/middleware` 的 `HttpGuard<TScope>` 函数组合（非 NestJS `AuthGuard` 类）。统一会话身份解析在 `packages/fn/session-auth.ts:62-77`：要求 `wbo_sid` Cookie + `x-csrf-token` 头 + HMAC 常量时间校验 + 会话未撤销未过期 + 从 PG RPC 读权限码。

权限码契约（`packages/contracts/permission.ts:8-15`）：

| 权限码 | 含义 |
| --- | --- |
| `options:read` / `options:update` | 系统配置读写 |
| `content:read` / `content:update` | 内容与菜单读写 |
| `log:read` | 操作与登录日志查询 |
| `user:manage` | 角色分配 |

RBAC 来源（`packages/fn/session-auth.ts:133-140`、`cloudfunctions/auth/lib/user-directory.ts:80-96`）：`admin` 角色取 `auth_dir_permission_keys()` 全量，其余取 `auth_dir_role_permissions(p_role)`，异常降级为空权限（不静默放行）。

### 3.2 各云函数守卫

| 云函数 | 守卫实现 | 要点 |
| --- | --- | --- |
| `options` | `cloudfunctions/options/middleware/guards.ts:34-94` | `createAdminGuard` 双通道：Bearer 走 `OPTIONS_ADMIN_KEY`/`_NEXT` 常量时间比较（长度 ≥ 32），否则走会话 + CSRF + 权限码；`createInternalGuard` 仅 Bearer 管理密钥 + CIDR 白名单 |
| `content` | `cloudfunctions/content/middleware/guards.ts:38-69` | `createSessionGuard` 仅会话 + CSRF + 权限码；`createTenantGuard` 固定回填 `FIXED_TENANT_ID`，忽略客户端 `tenantId` |
| `system` | `cloudfunctions/system/middleware/guards.ts:20-48` | `createAuthGuard` 对 GET 同样要求 `x-csrf-token` + `log:read`；按服务端 IP 限 `5 / 60` QPS |
| `auth` | `cloudfunctions/auth/routes.ts:383-441` | `/admin/role` 要求会话 + CSRF + 限流 + `user:manage`，禁止修改自身角色 |

守卫顺序示例（`cloudfunctions/options/routes/shared.ts:22-34`、`content/routes/shared.ts:27-36`）：`createCidrGuard` → `createJsonGuard` → `createRateGuard('public')` → 身份/权限守卫 → `createRateGuard('admin')` → 租户守卫。CIDR 白名单由 `OPTIONS_ALLOWED_CIDRS`、`CONTENT_ALLOWED_CIDRS` 配置（`packages/fn/config.ts:36-92`）。

前端 `apps/src/cloudbase/guards.ts:18-89` 提供 `authLoader` 与 `permissionLoader`，先认证后授权，未认证跳登录页、越权跳 `/403`；前端权限仅辅助拦截，权威在服务端。

---

## 4. 限流与防滥用

### 4.1 `auth` 云函数：分布式滑动窗口 + 封禁

`cloudfunctions/auth/lib/config.ts:34-43,98-104` 默认阈值：

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `RATE_LIMIT_WINDOW_SECONDS` | 60 | 滑动窗口秒数 |
| `LOGIN_RATE_LIMIT` | 30 | 登录桶上限 |
| `GLOBAL_RATE_LIMIT` | 100 | 全局桶上限 |
| `BLOCK_WINDOW_SECONDS` | 300 | 失败计数窗口 |
| `MAX_IP_FAILURES` / `MAX_USER_FAILURES` | 10 / 5 | 封禁触发阈值 |
| `BLOCK_DURATION_SECONDS` | 1800 | 封禁时长（30 分钟） |

`cloudfunctions/auth/lib/rate-limit.ts:25-75` 以内存 TTL 快通道（1s / 500 条，仅缓存拒绝结果）+ `store.consumeRateWindow` 原子自增 CAS（最多 4 次，`doc-store.ts:286-330`）实现；作用域名经 `normalizeScopeKey = sha256Hex(raw).slice(0,64)` 规范化（`lockout.ts:11-13`）。存储异常返回 503，真实超限返回 429 `RATE_LIMITED`。

`/local/login` 按 IP + username 双维度计数封禁（`routes.ts:291-306`）；公开 `/login/failure`（:635-674）**仅按服务端可信 IP 计数与封禁**，不按客户端上报 username 封禁（防伪造用户名导致账号拒绝服务），且已封禁时不再累计以免无限延长封禁；`cloudbaseLogin` 仅按 IP 封禁判定（:234-236）。失败封禁写 `cb_login_alerts`（1 小时过期，`login-log.service.ts:50-125`），前端仅在 `ApiBizError.code === 'FORBIDDEN'` 时进入封禁态展示 Alert（`useLogin.ts:166-171,251-264`）。

### 4.2 `cloudfunctionone` 框架令牌桶

| 云函数 | 阈值 | 代码依据 |
| --- | --- | --- |
| `content` | 60 QPS / burst 120，按 `scope.uid ?? scope.clientIp` | `cloudfunctions/content/middleware/guards.ts:15-17,58-62` |
| `options` | 60 QPS / burst 120，按 `scope.keyId ?? scope.clientIp`，超限带 `Retry-After` | `cloudfunctions/options/middleware/guards.ts:16-20,83-87`、`options/index.ts:34-35` |
| `system` | `5 / 60` QPS、burst 5，按服务端 IP | `cloudfunctions/system/middleware/guards.ts:14-18,40-48` |

HTTP 内核默认超时 10000ms、4xx 不重试（`packages/http/http-client.ts:151-158,178-198`）；短信验证码重发仅有前端 60 秒倒计时（`useLogin.ts:293,354`）。

---

## 5. 安全响应头与 CSP

### 5.1 云函数响应头

4 个 HTTP 云函数入口均注入 `securityHeaders: DEFAULT_SECURITY_HEADERS`（`cloudfunctions/auth/index.ts:102,155`、`content/index.ts:29`、`options/index.ts:26`、`system/index.ts:22`）。框架定义（`cloudfunctionone/packages/runtime/src/middleware/http/response.ts:13-21`）：

| 响应头 | 值 |
| --- | --- |
| `Content-Type` | `application/json; charset=utf-8` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `no-referrer` |
| `Cache-Control` | `no-store` |
| `Content-Security-Policy` | `default-src 'none'` |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` |

框架校验头名/头值控制字符，附加头不得覆盖安全基线（同文件 40-78 行）。

### 5.2 前端生产 CSP meta

`apps/vite.config.ts:16-40` 的 `injectProductionCsp()`（`apply: 'build'`，`transformIndexHtml` 的 `pre` 阶段）在 `<head>` 注入 `<meta http-equiv="Content-Security-Policy">`：

| 指令 | 值 |
| --- | --- |
| `default-src` / `script-src` | `'self'` |
| `style-src` | `'self' 'unsafe-inline'` |
| `img-src` | `'self' data: blob:` |
| `font-src` | `'self' data:` |
| `connect-src` | `'self'` + 5 个腾讯云域名 |
| `worker-src` | `'self' blob:` |
| `object-src` / `base-uri` / `form-action` | `'none'` / `'self'` / `'self'` |

本地开发不注入以免拦截 HMR；`dist/index.html` 已验证包含该 meta。

---

## 6. 密钥与环境配置

### 6.1 变量分组与注入边界

`.env.example` 将变量分为前端公开与服务端两组：

| 分组 | 变量 | 前端可见性 |
| --- | --- | --- |
| 前端公开 | `CLOUDBASE_ENV_ID`、`VITE_PUBLISHABLE_KEY`、`VITE_API_BASE`、`VITE_API_URL`、`VITE_FILE_DOMAIN`、`VITE_REFRESH_ENABLED` | 构建期通过 `define` 或 `import.meta.env` 注入（`apps/vite.config.ts:53`、`apps/src/cloudbase/config.ts:6-60`） |
| 数据库脚本 | `PG_DSN`、`PG_SSL_CA` | 仅本地 `pnpm db:*` |
| 云函数服务端 | `CLOUDBASE_REGION`、`CLOUDBASE_APIKEY`、`CLOUDBASE_MASTER_KEY(_NEXT)`、`AUTH_SESSION_KEY`、`CSRF_TOKEN_SECRET`、`OPTIONS_ENCRYPTION_KEY`、`OPTIONS_ADMIN_KEY`、`AUTH_CORS_ORIGINS`、各类 TTL/限流阈值 | 不注入前端，由各 `function.config.ts` 的 `envKeys` 声明 |

`VITE_PUBLISHABLE_KEY` 明确标注为公开凭证；非密钥类允许默认回退（如 `VITE_API_BASE` 默认 `/api`、region 默认 `ap-shanghai`）。

### 6.2 fail-fast 与初始化

密钥类变量无默认回退，缺失即抛错：`cloudfunctions/auth/lib/config.ts:74-87`、`cloudfunctions/options/lib/config.ts:23-59`、`cloudfunctions/content/lib/config.ts:20-37`、`cloudfunctions/system/lib/config.ts:14-29`、`apps/src/cloudbase/config.ts:63-71`。

`apps/scripts/cloudbase-init.ts:27-34,64-67,95-125` 自动为 `AUTH_SESSION_KEY`、`CSRF_TOKEN_SECRET`、`OPTIONS_ENCRYPTION_KEY`、`OPTIONS_ADMIN_KEY`、`CLOUDBASE_MASTER_KEY`、`CLOUDBASE_MASTER_KEY_NEXT` 生成 32 字节随机值（base64 或 hex），已有值绝不覆盖；`findMissingKeys` 与 `REQUIRED_RUNTIME_KEYS`（:43-54,213-222）在必要键缺失时阻断部署，日志只列键名不回显值。

敏感配置加密：`cloudfunctions/options/lib/secret.service.ts:9-23` 使用 AES-256-GCM 双密钥槽轮换，管理端值展示固定掩码 `'******'`。`.gitignore:14-17` 忽略 `.env`、`.env.*` 并保留 `!.env.example`，另忽略 `.cloudbase/`、`apps/public/config.json`、`*.log`。

---

## 7. 输入校验与注入防护

### 7.1 输入校验

| 位置 | 实现 |
| --- | --- |
| Auth 表单 | `useLogin.ts:37-50`、`useRegister.ts:20-27`（密码 12–256 位且两次一致）、`useChangePassword.ts:27-30` |
| `options` / `content` | `routes/fields.ts` 的 `parseBody` 统一 zod `safeParse`，失败归一 400 `PARAMS_INVALID`，不回显原始值；`content` 校验枚举、分页上限 100、`menuPath` 正则白名单与字段长度 |
| `system` | `lib/log.service.ts:25-54` 的 `logQuerySchema`/`loginQuerySchema` 校验 `page`/`pageSize` 与时间戳 |
| `auth` | `routes.ts:87-96,219-232,282-290,352-369,416-427,648-655` 手写边界校验；`local-auth.ts:11,56-61` 用户名白名单 |

### 7.2 注入与越权防护

- **查询参数化**：不存在 Prisma/TypeORM/Sequelize/Knex 与字符串拼接 SQL。CloudBase 文档库使用 `DatabaseService.collection(...)` 条件查询；PostgreSQL 全部经 `RdbService.rpc(fn, args)` 传命名参数（`cloudfunctions/content/lib/rpc.ts:137-270`、`cloudfunctions/auth/lib/pg-directory.ts:30-90`、`packages/fn/session-auth.ts:102-141`）。全新建库脚本（`packages/database/schema/0004_auth_rpc.sql`、`0005_content_rpc.sql`）与增量迁移（`packages/database/migrations/`）标注「入参一律走占位符」「全部 SECURITY DEFINER、撤销 PUBLIC、仅授 service_role」「SET search_path = pg_catalog, cms」。
- **RLS 隔离**：`packages/database/schema/0003_content_rls.sql` 对 11 张 `cbos.*` 表及 `cms_audit_log`、`cms_webhook_outbox` 启用并 FORCE RLS，按 `tenant_id = current_setting('app.tenant_id', true)` 隔离；动态 SQL 仅用于 DDL 循环，表名来自固定白名单数组并以 `%I` 转义。
- **其他防护**：CSV 公式注入 `= + - @ \t \r` 前缀加单引号（`cloudfunctions/system/lib/csv.ts:6-12`）；登录与日志文本控制字符/换行清洗（`cloudfunctions/auth/lib/login-log.service.ts:44-48`、`packages/fn/logging.ts:31-37`）；请求路径合法性（`packages/http/http-client.ts:53-63`）；写请求 Content-Type 与跨站 Origin 白名单校验（`cloudfunctions/auth/routes.ts:700-722`）。

---

## 8. 日志与脱敏

### 8.1 脱敏机制

`packages/fn/logging.ts`：

| 项 | 实现 |
| --- | --- |
| 敏感键正则 | `SENSITIVE_KEY_RE`（:22）：`password\|passwd\|token\|secret\|api_?key\|authorization\|session_?key\|encrypted_?data\|openid\|unionid\|phone_?number\|ticket\|credential\|cookie` |
| 文本脱敏 | `redactErrorText`（:32-37）遮盖 `Bearer xxx`、敏感键值与 JWT 片段 `eyJ...`，再经 `sanitizeText` 净化截断 |
| 对象脱敏 | `redactSensitive`（:45-67）递归清洗，敏感键置 `[redacted]`，深度上限 5，字符串限长 |
| 日志分类 | `resolveLogTypes`（:90-110）：`access`（每次请求）、`error`（≥500）、`security`（401/403/429）、`operation`（写操作且 <400） |
| 摘要输出 | `writeSummary`（:113-127）与 `runCompletionLog`（:151-190）输出 info 级单行 JSON 摘要，仅标量字段，无请求体/响应体 |

敏感配置审计仅记录脱敏前缀，如角色变更与改密联动仅记录 `uidPrefix` 前 8 位（`cloudfunctions/auth/routes.ts:432-438,615-618`、`lib/user-directory.ts:89-94,110-115,138-142`）。

### 8.2 保留期与错误响应

`packages/fn/logging.constants.ts:7-28` 与 `packages/fn/logging-store.ts:60-95`（按 `requestId` 派生 `_id` 幂等写入，`_expireAt` 自动过期）：

| 集合 | 保留期 |
| --- | --- |
| `cb_access_logs`、`cb_audit_run_logs` | 30 天 |
| `cb_operation_logs`、`cb_login_logs` | 6 个月 |
| `cb_login_alerts` | 1 小时 |
| `cb_audit_failed_queue` | 不自动删除 |

`cloudfunctions/system/lib/log.service.ts:115-119` 提供 `cleanupLogsByRetention(retentionMonths = 6)`，不向前端开放删除端点。失败队列哨兵达到 10 条时输出 info 级 `[auditor][告警]` 摘要（`cloudfunctions/auditor/index.ts:9-52`），由 `system/lib/audit-runner.ts` 经 24 小时节流触发。

错误响应：`cloudfunctions/auth/lib/response.ts:62-86` 的 `summarizeError` 仅输出错误名/码/脱敏截断消息，未知异常固定返回 `INTERNAL_ERROR` 文案；`cloudfunctions/auth/index.ts:143-157` 入口异常仅 `reason.slice(0,200)` 后返回固定文案。结构化摘要统一以 `console.info` 输出供 info 级采集，不存在 CLS SDK 或独立日志框架。

---

## 9. 前端渲染与设备指纹

- **HTML 渲染**：全仓仅一处 `dangerouslySetInnerHTML`（`packages/shadcn/ui/chart.tsx:90-109`），用于 shadcn `ChartStyle` 生成 `<style>` 主题 CSS，不渲染用户输入；`innerHTML`/`outerHTML` 赋值 0 处。正文由 Tiptap `EditorContent` 渲染（`apps/src/pages/Content/components/RichTextEditor.tsx:39-53`），服务端仅白名单持久化 `content` 字段（`cloudfunctions/content/routes/fields.ts:34`），**无 HTML 净化库**。主要防线为 React 默认转义与生产 CSP `script-src 'self'`。
- **设备指纹**：`apps/src/utils/device-fingerprint.ts:20-60` 采集 `userAgent`、屏幕尺寸、`colorDepth`、时区、`language`、`platform`、`hardwareConcurrency`、`deviceMemory`、`ontouchstart`、`timezoneOffset`，优先 Web Crypto SHA-256（回退 FNV-1a 64 位），原始特征不传输不落盘；仅随登录/失败上报作审计记录（`cloudfunctions/auth/routes.ts:267,665`），**不参与封禁判定**。不采集 IP、GPS、MAC、IMEI、硬件序列号。

---

## 10. 未实现项事实表

以下能力在代码中**不存在**，不得在文档、评审或测试中假定其生效：

| 类别 | 未实现项 |
| --- | --- |
| 认证 | 2FA/多因素认证、敏感操作二次认证、服务端 JWT 签名/JWKS 校验、`__Host-` Cookie 前缀、HTTP 层 HTTPS 跳转 |
| 鉴权 | NestJS `AuthGuard` 类与装饰器、DTO `@Exclude()`/`@Expose()` 类变换 |
| 限流 | 熔断（circuit breaker）、配额管理（quota）、费用预警、按客户端上报用户名的公开失败封禁、短信服务端 60 秒限次、媒体上传专属配额 |
| 响应头 | `Permissions-Policy`、HTTP 响应头中的 CSP `frame-ancestors`、静态托管自定义响应头、`helmet` 中间件 |
| 密钥 | KMS / Vault / SSM 集成、`<your-xxx-key>` 占位符模板（模板使用空值 `KEY=`）、`JWT_SECRET_KEY` 等旧变量 |
| 输入与注入 | Prisma/TypeORM/Sequelize/Knex、DOMPurify 与富文本 HTML 净化 |
| 日志 | winston/pino 等独立日志框架、CLS SDK 或采集配置（仅 info 级 stdout 约定） |
| 合规功能 | 隐私政策页、用户协议页、单独同意与撤回机制、数据可携带性接口、GDPR/PIPL 专项代码；`retention_policy` 仅为公开元信息字符串（`cloudfunctions/options/lib/presets.ts:28`） |

---

## 11. 安全设计说明与自检

### 11.1 安全设计说明

涉及安全机制实现（会话、CSRF、限流、封禁、密钥、加密、脱敏、权限守卫等）的改动，须在 PR 描述或代码注释中附【安全设计说明】，包含机制目标、实现方式、关键阈值及选择理由、未覆盖风险与缓解措施。

### 11.2 提交前自检

| 检查项 | 核对位置 |
| --- | --- |
| 服务端密钥不进入前端 `import.meta.env`，新增密钥在 `function.config.ts` 声明且 fail-fast | `apps/src/cloudbase/config.ts`、`cloudfunctions/*/lib/config.ts` |
| 管理端点挂载对应 `HttpGuard` 与权限码，租户由服务端固定 | `cloudfunctions/*/middleware/guards.ts` |
| 写请求携带 `x-csrf-token`，Cookie 保持 `HttpOnly`、`Secure` | `packages/http/http-client.ts`、`cloudfunctions/auth/lib/session.ts` |
| 输入经 zod 或白名单校验，数据库访问走 RPC 命名参数/文档库条件查询 | `cloudfunctions/*/routes/fields.ts`、`packages/database/schema/*.sql`、`packages/database/migrations/*.sql` |
| 日志摘要经 `redactSensitive`/`redactErrorText` 处理，以 info 级输出，错误响应不回显堆栈 | `packages/fn/logging.ts`、`cloudfunctions/auth/lib/response.ts` |
| 新增限流/封禁作用域的键经 `normalizeScopeKey` 规范化，区分存储异常与真实超限 | `cloudfunctions/auth/lib/rate-limit.ts`、`lockout.ts` |
| 提交前执行 `pnpm run lint`、`pnpm run typecheck`、`pnpm run test` | `package.json:10-25` |
