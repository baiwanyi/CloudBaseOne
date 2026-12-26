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
    B["浏览器 SPA"] -->|"HTTPS + Authorization: Bearer access_token"| G["CloudBase HTTP 网关"]
    G --> F["cloudfunctions/* defineFunction"]
    F --> V["HttpGuard 守卫链<br/>CIDR / JSON / 限流 / 身份权限 / 租户"]
    V --> D["CloudBase 文档库 + PostgreSQL RPC/RLS"]
    B -->|"仅认证与媒体上传"| SDK["@cloudbase/js-sdk"]
```

| 信任边界 | 现行控制 |
| --- | --- |
| 浏览器 ↔ 网关 | 生产构建 CSP meta、CloudBase Auth access_token、精确来源白名单 |
| 网关 ↔ 云函数 | `DEFAULT_SECURITY_HEADERS`、CIDR 白名单、Content-Type/Origin 校验、令牌桶与 CAS 滑动窗口 |
| 云函数 ↔ 数据 | Bearer 身份 + 权限码、身份推导 `tenantId`、RPC 命名参数、RLS、密钥 fail-fast |
| 日志输出 | 递归脱敏、控制字符清洗、info 级单行摘要、错误响应不回显堆栈 |

---

## 2. 认证与会话

### 2.1 前端登录链路

`apps/src/cloudbase/provider.tsx` 以 `authMode: 'cloudbase'`、`endPointMode: 'GATEWAY'`、`persistence: 'local'` 初始化 SDK，并注册 `getAccessToken(readAccessToken(auth))` 令牌读取器。`apps/src/cloudbase/auth.ts` 封装 `signInWithPassword`、`signUp`、`signInWithOtp`、`signInWithOAuth`、`getSession`、`signOut`、`verifyOtp` 等。

`apps/src/pages/Auth/hook/useLogin.ts` 编排密码登录、邮箱/短信 OTP 与 OAuth；登录成功后调用 `authService.currentUser(sdkAccessToken)` 经 `/auth/currentUser` 取得服务端身份与权限并写入本地会话（`setUserInfo`）。OAuth 回调经 `apps/src/cloudbase/OAuthSessionBridge.tsx` 校验 `state` 一致并用 `safeRedirectTarget` 拒绝 `//`、反斜杠与控制字符，防开放重定向。

401 恢复链：`packages/http/http-client.ts` 与 `apps/src/main.tsx` 调用 `authService.sessionCheck()`（`/auth/currentUser` 探测，5 秒超时）确认身份；成功则幂等重试一次，确认未认证才清理本地会话，网络错误或 5xx 不清理。空闲超时 15 分钟自动登出并提前 60 秒告警（`apps/src/pages/Auth/hook/useIdleTimeout.ts`）。前端 `sessionStorage` 仅缓存白名单字段 `['uid','nickname','avatar','role','permissionKeys']`（`apps/src/cloudbase/session.ts`），令牌由 SDK 持有。

### 2.2 Bearer 身份解析与平台核验

`packages/fn/tenant-auth.ts` 的 `resolveTenantIdentity` 从 `Authorization: Bearer` 提取令牌（长度上限 8192），校验 `exp` 未过期、`iat` 位于近 7 天内且非未来，提取 `uid`/`sub`/`user_id` 去重候选后逐个交 `verifyUid` 核验。

平台核验器 `createGatewayUidVerifier`（`packages/fn/tenant-session.ts`）请求 `https://${envId}.api.tcloudbasegateway.com/auth/v1/user/me?client_id=...`（5 秒超时），响应 uid 与候选严格一致才通过，成功结果按令牌 SHA-256 缓存 30 秒（上限 500 条）；非 2xx、结构非法或异常 fail-closed 返回 null。核验通过后调用 `tenant_auth_resolve`（仅 status 为 ACTIVE）取得 `tenantId`/`roleCode`/`userName`/`storeIds`，并按 `getRolePermissions(roleCode)` 注入权限。

### 2.3 Bearer 会话与身份映射

- 登录态：CloudBase Auth SDK 以 `persistence: 'local'` 持有 access/refresh token 并负责刷新；前端不写 Cookie、不签发 CSRF Token。


- 身份来源：`tenant_auth_resolve` 按 `cloudbase_uid` 读取 `cbos.tenant_user`（仅 ACTIVE）并聚合 `cbos.store_user` 门店列表；登录流水写入 `cbos.login_log`。

### 2.4 租户与身份底座

- 表：`cbos.tenant`、`cbos.tenant_user`、`cbos.store_user`、`cbos.login_log`（`packages/database/schema/0010_tenant_auth_domain.sql`、迁移 `0048`）；`tenant_user`/`store_user`/`login_log` 启用 ENABLE + FORCE RLS（`app.current_tenant::bigint`）。已知偏差：当前环境 PG 表 owner 与 `service_role` 均 `rolbypassrls=true`，RLS 不构成真正边界，RPC 与查询必须显式按 `tenant_id` 过滤。旧 `cbos.users`/`roles`/`permissions`/`usermeta` 与 `auth_dir_*`/`auth_admin_*` RPC 已由 `migrations/0051_retire_legacy_auth.sql` 退役；新 CloudBase Auth 用户须由具备 `system:user` 权限者在 `tenant_user` 预建档，否则 `/auth/currentUser` 返回 401。

---

## 3. 鉴权与权限

### 3.1 守卫组合

鉴权基于 `cloudfunctionone/runtime/middleware` 的 `HttpGuard<TScope>` 函数组合（非 NestJS `AuthGuard` 类）。统一身份解析在 `packages/fn/tenant-auth.ts`（`resolveTenantIdentity`）并通过 `packages/fn/tenant-session.ts` 装配：Bearer → 网关核验 uid → `tenant_auth_resolve` → 权限矩阵注入。

权限码契约（`packages/contracts/permission.ts`）：18 个 `{module}:{action}` 权限码（`config:manage`、`content:read|update`、`site:read|update`、`system:log|user|role`、`product:read|update`、`order:read|update`、`payment:read|update`、`scene:read|update`、`agent:read|update`），6 个固定角色由 `ROLE_PERMISSION_MATRIX` 映射（`platform_admin`/`tenant_owner` 全 18、`store_manager` 10、`cashier` 4、`finance` 4、`support` 5）。


RBAC 来源：`getRolePermissions(roleCode)` 在身份解析阶段注入，不读取数据库权限表；未知或非法角色 fail-closed 返回未认证。

### 3.2 各云函数守卫

| 云函数 | 守卫实现 | 要点 |
| --- | --- | --- |
| `options` | `cloudfunctions/options/middleware/guards.ts` | `createAdminGuard` 双通道：Bearer 命中 `OPTIONS_ADMIN_KEY`/`_NEXT` 走管理密钥（常量时间比较，长度 ≥ 32），否则经 `createTenantIdentityResolver` 解析 Bearer 身份并校验 `config:manage`；`createInternalGuard` 仅管理密钥 Bearer |
| `content` | `cloudfunctions/content/middleware/guards.ts` | `createSessionGuard` 经 Bearer 身份解析 + 权限码精确匹配（agent/order/payment/product/scene 同构）；`createTenantGuard` 仅在租户为空时回填默认租户 |
| `system` | `cloudfunctions/system/middleware/guards.ts` | `createAuthGuard` 经 Bearer 身份 + `system:log` 权限码；按服务端 IP 限 `5 / 60` QPS |
| `auth` | `cloudfunctions/auth/routes/tenant.ts` | `/auth/currentUser` 写 SUCCESS 登录流水；`/auth/internal/loginReport` 匿名写 FAILED；`/auth/admin/tenantUser/*` 需 `system:user`；`/auth/admin/role/*` 需 `system:role`；`/auth/admin/loginLogs` 需 `system:log`；`tenant_id` 一律取自身份 |

守卫顺序示例（`cloudfunctions/options/routes/shared.ts:22-34`、`content/routes/shared.ts:27-36`）：`createCidrGuard` → `createJsonGuard` → `createRateGuard('public')` → 身份/权限守卫 → `createRateGuard('admin')` → 租户守卫。CIDR 白名单由 `OPTIONS_ALLOWED_CIDRS`、`CONTENT_ALLOWED_CIDRS` 配置（`packages/fn/config.ts:36-92`）。

前端 `apps/src/cloudbase/guards.ts:18-89` 提供 `authLoader` 与 `permissionLoader`，先认证后授权，未认证跳登录页、越权跳 `/403`；前端权限仅辅助拦截，权威在服务端。

---

## 4. 限流与防滥用

### 4.1 `auth` 云函数：无自建限流与封禁

`auth` 云函数当前仅保留 Bearer 身份路由（`/auth/currentUser`、`/auth/internal/loginReport`、租户员工/角色/登录日志管理），不再实现自建分布式滑动窗口、登录封禁与本地账号锁定；旧限流/封禁/刷新令牌模块已物理删除。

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

全部 HTTP 云函数入口统一注入 `API_SECURITY_HEADERS`（`packages/fn/security-headers.ts`，在框架 `DEFAULT_SECURITY_HEADERS` 基线之上补充 `frame-ancestors 'none'`、HSTS preload 与 `Permissions-Policy`），并通过 `withRequestIdHeader` 附加 `X-Request-Id`。

| 响应头 | 值 |
| --- | --- |
| `Content-Type` | `application/json; charset=utf-8` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `no-referrer` |
| `Cache-Control` | `no-store` |
| `Content-Security-Policy` | `default-src 'none'; frame-ancestors 'none'` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains; preload` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` |

框架校验头名/头值控制字符，附加头不得覆盖安全基线。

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
| 前端公开 | `CLOUDBASE_ENV_ID`、`VITE_PUBLISHABLE_KEY`、`VITE_API_BASE`、`VITE_API_URL`、`VITE_FILE_DOMAIN` | 构建期通过 `define` 或 `import.meta.env` 注入（`apps/vite.config.ts`、`apps/src/cloudbase/config.ts`） |
| 数据库脚本 | `PG_DSN`、`PG_SSL_CA` | 仅本地 `pnpm db:*` |
| 云函数服务端 | `CLOUDBASE_REGION`、`CLOUDBASE_APIKEY`、`CLOUDBASE_MASTER_KEY(_NEXT)`、`OPTIONS_ENCRYPTION_KEY`、`OPTIONS_ADMIN_KEY` | 不注入前端，由各 `function.config.ts` 的 `envKeys` 声明 |

`VITE_PUBLISHABLE_KEY` 明确标注为公开凭证；非密钥类允许默认回退（如 `VITE_API_BASE` 默认 `/api`、region 默认 `ap-shanghai`）。

### 6.2 fail-fast 与初始化

密钥类变量无默认回退，缺失即抛错：`cloudfunctions/auth/lib/config.ts`、`cloudfunctions/options/lib/config.ts`、`cloudfunctions/content/lib/config.ts`、`cloudfunctions/system/lib/config.ts`、`apps/src/cloudbase/config.ts`。

`apps/scripts/cloudbase-init.ts` 自动为 `OPTIONS_ENCRYPTION_KEY`、`OPTIONS_ADMIN_KEY`、`CLOUDBASE_MASTER_KEY`、`CLOUDBASE_MASTER_KEY_NEXT` 生成 32 字节随机值（base64 或 hex），已有值绝不覆盖；`findMissingKeys` 与 `REQUIRED_RUNTIME_KEYS` 在必要键缺失时阻断部署，日志只列键名不回显值。

敏感配置加密：`cloudfunctions/options/lib/secret.service.ts:9-23` 使用 AES-256-GCM 双密钥槽轮换，管理端值展示固定掩码 `'******'`。`.gitignore:14-17` 忽略 `.env`、`.env.*` 并保留 `!.env.example`，另忽略 `.cloudbase/`、`apps/public/config.json`、`*.log`。

---

## 7. 输入校验与注入防护

### 7.1 输入校验

| 位置 | 实现 |
| --- | --- |
| Auth 表单 | `useLogin.ts:37-50`、`useRegister.ts:20-27`（密码 12–256 位且两次一致）、`useChangePassword.ts:27-30` |
| `options` / `content` | `routes/fields.ts` 的 `parseBody` 统一 zod `safeParse`，失败归一 400 `PARAMS_INVALID`，不回显原始值；`content` 校验枚举、分页上限 100、`menuPath` 正则白名单与字段长度 |
| `system` | `lib/log.service.ts:25-54` 的 `logQuerySchema`/`loginQuerySchema` 校验 `page`/`pageSize` 与时间戳 |
| `auth` | `routes/tenant.ts` 的 `readRequiredString` 与分页/角色参数校验（401/403/400/409/503 归一） |

### 7.2 注入与越权防护

- **查询参数化**：不存在 Prisma/TypeORM/Sequelize/Knex 与字符串拼接 SQL。CloudBase 文档库使用 `DatabaseService.collection(...)` 条件查询；PostgreSQL 全部经 `RdbService.rpc(fn, args)` 传命名参数（`cloudfunctions/content/lib/rpc.ts`、`packages/fn/tenant-session.ts`）。全新建库脚本（`packages/database/schema/0011_tenant_auth_rpc.sql`、`0005_content_rpc.sql`）与增量迁移（`packages/database/migrations/`）标注「入参走占位符」「全部 SECURITY DEFINER、撤销 PUBLIC、仅授 service_role」「SET search_path = pg_catalog, cbos」。
- **RLS 隔离**：`packages/database/schema/0003_content_rls.sql` 对 `cbos.*` 业务表与 `0010_tenant_auth_domain.sql` 的 `tenant_user`/`store_user`/`login_log` 启用并 FORCE RLS，按 `tenant_id = current_setting('app.current_tenant', true)::bigint` 隔离；动态 SQL 仅用于 DDL 循环，表名来自固定白名单数组并以 `%I` 转义。注：当前环境 `service_role` 与表 owner 的 `rolbypassrls=true`，查询仍需显式 `tenant_id` 过滤。
- **其他防护**：CSV 公式注入 `= + - @ \t \r` 前缀加单引号（`cloudfunctions/system/lib/csv.ts`）；登录与日志文本控制字符/换行清洗（`cloudfunctions/auth/routes/tenant.ts`、`packages/fn/logging.ts`）；请求路径合法性（`packages/http/http-client.ts`）；写请求 Content-Type 校验与来源 CIDR 白名单（各函数 `middleware/guards.ts`）。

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

敏感字段脱敏：登录流水仅记录用户名、IP、UA 与归一失败原因（`cloudfunctions/auth/routes/tenant.ts`），不记录密码、令牌或请求体。

### 8.2 保留期与错误响应

`packages/fn/logging.constants.ts:7-28` 与 `packages/fn/logging-store.ts:60-95`（按 `requestId` 派生 `_id` 幂等写入，`_expireAt` 自动过期）：

| 集合 | 保留期 |
| --- | --- |
| `cb_access_logs`、`cb_audit_run_logs` | 30 天 |
| `cb_operation_logs` | 6 个月 |
| `cb_audit_failed_queue` | 不自动删除 |

`cloudfunctions/system/lib/log.service.ts:115-119` 提供 `cleanupLogsByRetention(retentionMonths = 6)`，不向前端开放删除端点。失败队列哨兵达到 10 条时输出 info 级 `[auditor][告警]` 摘要（`cloudfunctions/auditor/index.ts:9-52`），由 `system/lib/audit-runner.ts` 经 24 小时节流触发。

错误响应：`cloudfunctions/auth/lib/response.ts` 的 `summarizeError` 仅输出错误名/码/脱敏截断消息，未知异常固定返回 `INTERNAL_ERROR` 文案；`cloudfunctions/auth/index.ts` 入口异常仅 `reason.slice(0,200)` 后返回固定文案。结构化摘要统一以 `console.info` 输出供 info 级采集，不存在 CLS SDK 或独立日志框架。

---

## 9. 前端渲染与设备指纹

- **HTML 渲染**：全仓仅一处 `dangerouslySetInnerHTML`（`packages/shadcn/ui/chart.tsx:90-109`），用于 shadcn `ChartStyle` 生成 `<style>` 主题 CSS，不渲染用户输入；`innerHTML`/`outerHTML` 赋值 0 处。正文由 Tiptap `EditorContent` 渲染（`apps/src/pages/Content/components/RichTextEditor.tsx:39-53`），服务端仅白名单持久化 `content` 字段（`cloudfunctions/content/routes/fields.ts:34`），**无 HTML 净化库**。主要防线为 React 默认转义与生产 CSP `script-src 'self'`。
设备指纹：`apps/src/utils/device-fingerprint.ts` 采集 `userAgent`、屏幕尺寸、`colorDepth`、时区、`language`、`platform`、`hardwareConcurrency`、`deviceMemory`、`ontouchstart`、`timezoneOffset`，优先 Web Crypto SHA-256（回退 FNV-1a 64 位），原始特征不传输不落盘；当前认证端点不读取 `deviceFingerprint`，**不参与封禁判定**。不采集 IP、GPS、MAC、IMEI、硬件序列号。

---

## 10. 未实现项事实表

以下能力在代码中**不存在**，不得在文档、评审或测试中假定其生效：

| 类别 | 未实现项 |
| --- | --- |
| 认证 | 2FA/多因素认证、敏感操作二次认证、服务端 JWT 签名/JWKS 校验、HTTP 层 HTTPS 跳转 |
| 鉴权 | NestJS `AuthGuard` 类与装饰器、DTO `@Exclude()`/`@Expose()` 类变换 |
| 限流 | 熔断（circuit breaker）、配额管理（quota）、费用预警、按客户端上报用户名的公开失败封禁、短信服务端 60 秒限次 |
| 响应头 | 静态托管自定义响应头、`helmet` 中间件 |
| 密钥 | KMS / Vault / SSM 集成、`<your-xxx-key>` 占位符模板（模板使用空值 `KEY=`）、`JWT_SECRET_KEY` 等旧变量 |
| 输入与注入 | Prisma/TypeORM/Sequelize/Knex、DOMPurify 与富文本 HTML 净化 |
| 日志 | winston/pino 等独立日志框架、CLS SDK 或采集配置（仅 info 级 stdout 约定） |
| 合规功能 | 隐私政策页、用户协议页、单独同意与撤回机制、数据可携带性接口、GDPR/PIPL 专项代码；`retention_policy` 仅为公开元信息字符串（`cloudfunctions/options/lib/presets.ts:28`） |

---

## 11. 安全设计说明与自检

### 11.1 安全设计说明

涉及安全机制实现（Bearer 身份解析、限流、密钥、加密、脱敏、权限守卫等）的改动，须在 PR 描述或代码注释中附【安全设计说明】，包含机制目标、实现方式、关键阈值及选择理由、未覆盖风险与缓解措施。

### 11.2 提交前自检

| 检查项 | 核对位置 |
| --- | --- |
| 服务端密钥不进入前端 `import.meta.env`，新增密钥在 `function.config.ts` 声明且 fail-fast | `apps/src/cloudbase/config.ts`、`cloudfunctions/*/lib/config.ts` |
| 管理端点挂载对应 `HttpGuard` 与权限码，租户由身份推导 | `cloudfunctions/*/middleware/guards.ts` |
| 请求携带 CloudBase Auth Bearer 令牌（`getAuthHeaders`），不在 Cookie 中存放会话凭据 | `packages/http/http-client.ts`、`apps/src/utils/request.ts` |
| 输入经 zod 或白名单校验，数据库访问走 RPC 命名参数/文档库条件查询 | `cloudfunctions/*/routes/fields.ts`、`packages/database/schema/*.sql`、`packages/database/migrations/*.sql` |
| 日志摘要经 `redactSensitive`/`redactErrorText` 处理，以 info 级输出，错误响应不回显堆栈 | `packages/fn/logging.ts`、`cloudfunctions/auth/lib/response.ts` |
| 新增限流作用域的键经规范化，区分存储异常与真实超限 | 各函数 `middleware/guards.ts` |
| 提交前执行 `pnpm run lint`、`pnpm run typecheck`、`pnpm run test` | `package.json:10-25` |
