# 用户认证规范（Authentication）

| 元数据 | 值 |
|---|---|
| 状态 | 已实施 |
| 版本 | 1.2.0 |
| 日期 | 2026-12-26 |
| 范围 | `packages/fn/tenant-auth.ts`、`packages/fn/tenant-session.ts`、`cloudfunctions/auth/`、`cloudfunctions/*/middleware/guards.ts`、`apps/src/cloudbase/`、`apps/src/services/auth.service.ts`、`apps/src/utils/request.ts`、`packages/contracts/`、`packages/database/{schema,migrations}/*tenant_auth*` |
| 事实来源 | 以实际代码为准；冲突时按 [docs/index.md](./index.md)「文档与代码一致性约定」同步修订 |

> 文中「必须 / 禁止 / 应当 / 可以」按 RFC 2119 语义解释；关键条款后以 `（依据：<代码位置>）` 标注。

---

## 1. 机制概览

本项目采用「CloudBase Auth SDK 登录 → 服务端 Bearer 身份解析 → `tenant_user` 租户角色映射 → 权限码守卫」的认证机制：

- **身份源**：CloudBase Auth（pg-auth / auth_v3，当前环境已开启用户名密码登录），前端 `@cloudbase/js-sdk` 以 `persistence: 'local'` 维护登录态；登录凭据与刷新由 SDK 持有，前端会话缓存只保存展示字段与权限 key（依据：`apps/src/cloudbase/provider.tsx`、`apps/src/cloudbase/session.ts`）。
- **令牌读取**：`token-reader.ts` 注册 SDK 的 `readAccessToken(auth)`，请求层在每次请求前读取 `Authorization: Bearer <access_token>`（依据：`apps/src/cloudbase/token-reader.ts`、`apps/src/utils/request.ts`）。
- **服务端身份解析**：`resolveTenantIdentity` 校验 Bearer 格式与令牌 `exp`/`iat` 窗口（`iat` 距今不超过 7 天），收集 JWT 的 `uid`/`sub`/`user_id` 候选列，逐个经 CloudBase Auth 网关 `/auth/v1/user/me` 权威核验；命中后调用 `tenant_auth_resolve` 映射租户与 6 角色白名单，失败一律 fail-closed 返回 `null`（依据：`packages/fn/tenant-auth.ts`、`packages/fn/tenant-session.ts`）。
- **权限**：权限码与角色矩阵集中声明于 `packages/contracts/permission.ts`（18 个 `{module}:{action}` 权限码、6 个固定角色），`tenant_auth_resolve` 仅返回 `tenant_id`/`role_code`/`status`/`storeIds`，权限由服务端按矩阵注入；业务守卫与前端路由守卫均按权限码精确匹配（依据：`packages/contracts/permission.ts`、`cloudfunctions/auth/routes/tenant.ts`、`apps/src/cloudbase/guards.ts`）。
- **无 Cookie / 无 CSRF**：会话不落 Cookie 与文档库，不签发 CSRF Token；`wbo_sid`、`wbo_refresh`、`X-CSRF-Token`、`AUTH_SESSION_KEY`、`CSRF_TOKEN_SECRET` 已全部移除（依据：`apps/src/utils/request.ts`、`packages/http/http-client.ts`）。
- **登录审计**：登录流水写入 PostgreSQL `cbos.login_log`（成功/失败、用户名、IP、UA、登录类型），由 `/auth/currentUser` 与 `/auth/internal/loginReport` 追加（依据：`cloudfunctions/auth/routes/tenant.ts`）。

| 术语 | 含义 |
|---|---|
| `TenantIdentity` | 服务端身份视图：`uid`、`tenantId`、`roleCode`、`userName`、`storeIds`、`permissions` |
| `tenant_user` | 员工与 CloudBase Auth UID 的映射表，唯一 `(tenant_id, cloudbase_uid)`，含 6 角色与状态 |
| `store_user` | 门店级授权表，按 `(tenant_id, store_id, user_id)` 唯一 |
| gateway 核验 | 调用 `https://<envId>.api.tcloudbasegateway.com/auth/v1/user/me` 验证令牌与返回的权威 uid |
| V4 包络 | 统一响应 `{code?, message?, result?, requestId}` |

---

## 2. 核心流程

### 2.1 登录与会话建立

```mermaid
sequenceDiagram
    participant F as 前端 useLogin
    participant S as CloudBase Auth SDK
    participant C as POST /auth/currentUser
    participant G as 网关 /auth/v1/user/me
    participant P as PostgreSQL tenant_auth_resolve
    F->>S: signInWithPassword（用户名/邮箱或手机号 + 密码）
    S-->>F: SDK 会话（access_token + refresh_token）
    F->>C: Bearer access_token
    C->>G: 候选 uid 逐个核验
    G-->>C: 权威 uid
    C->>P: tenant_auth_resolve(p_cloudbase_uid)
    P-->>C: tenantId / roleCode / status / userName / storeIds
    C-->>F: CurrentUserState + 写入 SUCCESS login_log
    F->>F: setUserInfo({uid, nickname, permissions}) → 跳转
```

- 登录成功必须调用 `/auth/currentUser` 取得服务端身份与权限后再写入本地会话缓存；本地缓存不作为鉴权依据（依据：`apps/src/pages/Auth/hook/useLogin.ts`、`apps/src/cloudbase/session.ts`）。
- 业务接口统一在 `request.ts` 注入 `Authorization`；CloudBase Auth 刷新由 SDK 负责，不再有 `/auth/refresh` 与 `/auth/logout` 端点，登出执行 SDK `signOut()` 后清理本地缓存（依据：`apps/src/cloudbase/context.ts`、`apps/src/layouts/AppHeader.tsx`）。
- 新 CloudBase Auth 用户必须先由具备 `system:user` 权限的管理员在 `tenant_user` 预建档（`/auth/admin/tenantUser/create`），否则 `/auth/currentUser` 因 `tenant_auth_resolve` 无数据而返回 401 `UNAUTHORIZED`（依据：`cloudfunctions/auth/routes/tenant.ts`、`packages/database/schema/0011_tenant_auth_rpc.sql`）。

### 2.2 服务端身份解析

`resolveTenantIdentity({ authorization, verifyUid, resolveIdentity })` 步骤（依据：`packages/fn/tenant-auth.ts`）：

1. `extractBearerToken` 仅接受 `^Bearer\s+(\S+)$` 形式，缺失或非 Bearer 返回 `null`。
2. 令牌长度上限 8192；按 `exp`/`iat` 校验：`exp <= now` 拒绝、`iat` 位于未来或距今超过 7 天拒绝。
3. 从 JWT payload 提取 `uid`/`sub`/`user_id` 去重候选，逐个调用注入的 `verifyUid(candidate, token)`；任一异常直接 `null`。
4. `resolveIdentity(uid)` 调用 `tenant_auth_resolve`（仅 `ACTIVE` 行）；`status !== 'ACTIVE'`、租户非正整数、`roleCode` 不在 `ROLE_CODES` 均返回 `null`。
5. 权限取 `getRolePermissions(roleCode)`，不读取数据库权限表。

网关核验实现 `createGatewayUidVerifier(envId)`（依据：`packages/fn/tenant-session.ts`）：

- `GET https://<envId>.api.tcloudbasegateway.com/auth/v1/user/me?client_id=<envId>`，请求超时 5 秒。
- 成功结果按令牌 SHA-256 缓存 30 秒、最多 500 条；缓存命中仍需与候选 uid 一致；非 2xx、结构非法或网络异常返回 `null`。
- 租户 RPC 经 `CloudBaseApp`（`endPointMode: 'GATEWAY'`）的 `RdbService.rpc` 调用，RPC 错误抛错并由上层归一。

### 2.3 前端会话探测与 401 恢复

- `authLoader` 本地缓存 `uid` 非空即放行；缺失时调用 `authService.sessionCheck()` 并通过 `setUserInfo` 写回，失败跳 `/auth/login?redirect_to=`；并发探测合并为一次（依据：`apps/src/cloudbase/guards.ts`）。
- `permissionLoader(required)` 以本地 `permissionKeys` 精确匹配，未认证跳登录、权限不足跳 `/403`（依据：`apps/src/cloudbase/guards.ts`）。
- `sessionCheck` 读取 SDK 令牌后以裸 `fetch` 请求 `/auth/currentUser`（5 秒超时）：401/非 JSON 返回 `null`，5xx 抛 `RequestStatusError`；无令牌直接返回 `null`（依据：`apps/src/services/auth.service.ts`）。
- `packages/http/http-client.ts` 收到 401 时调用注册的恢复回调，恢复成功仅重试一次；`main.tsx` 注册的恢复动作调用 `authService.sessionCheck()`，失败清理本地缓存（依据：`packages/http/http-client.ts`、`apps/src/main.tsx`）。
- `useIdleTimeout` 15 分钟无真实交互自动登出并跳转登录页（依据：`apps/src/pages/Auth/hook/useIdleTimeout.ts`）。

### 2.4 页面与管理端点

`cloudfunctions/auth/index.ts` 仅注册 `createTenantRoutes`，所有端点均为 `POST` JSON（依据：`cloudfunctions/auth/routes/tenant.ts`）：

| 端点 | 身份/权限 | 行为 |
|---|---|---|
| `/auth/currentUser` | Bearer（无权限码） | 返回 `CurrentUserState`（`authenticated/uid/tenantId/storeIds/permissions/user`），写 `SUCCESS` 登录流水；每次调用均写一条 |
| `/auth/internal/loginReport` | 匿名 | 记录 `FAILED` 登录流水（`username`、`reason` 归一截断 200 字），`tenant_id` 取 `DEFAULT_TENANT_ID`，响应 `{ ok: true }` |
| `/auth/admin/tenantUser/list` | `system:user` | `tenant_user_list` 分页检索（响应不包含手机号） |
| `/auth/admin/tenantUser/create` | `system:user` | 必填合法 `uid` 与 `roleCode`，经 `tenant_user_upsert` 建档 |
| `/auth/admin/tenantUser/update` | `system:user` | `uid` 必填；`roleCode` 缺省时经 `tenant_user_list` 查找原角色保留，仅更新 `userName` |
| `/auth/admin/tenantUser/disable` | `system:user` | `tenant_user_disable`，保护最后一个 ACTIVE `platform_admin`，冲突返回 409 |
| `/auth/admin/role/assign` | `system:role` | `{ uid, roleCode, storeIds? }` 经 `tenant_role_assign` 原子更新角色并重建门店授权 |
| `/auth/admin/role/list` | `system:role` | 返回 6 个固定角色与各自权限矩阵（只读） |
| `/auth/admin/loginLogs` | `system:log` | `tenant_login_log_list` 分页；`status` 仅 `SUCCESS`/`FAILED`，`loginType` 仅 `PASSWORD`/`WECHAT` |

- 端点鉴权失败返回 401 `UNAUTHORIZED`，权限码不足 403 `FORBIDDEN`，参数非法 400 `BAD_REQUEST`，禁用冲突 409 `CONFLICT`，RPC 异常以 info 级摘要记录并返回 503 `SERVICE_UNAVAILABLE`，不回显底层错误文本（依据：`cloudfunctions/auth/routes/tenant.ts`）。
- 业务云函数（agent/content/options/order/payment/product/scene/system）守卫通过 `createTenantIdentityResolver` 解析 Bearer 身份并校验权限码；`options` 管理面仍支持管理密钥与 Bearer 双通道（依据：各函数 `middleware/guards.ts`）。

---

## 3. 数据模型与 RPC

### 3.1 PostgreSQL 表

| 表 | 关键约束 | 说明 |
|---|---|---|
| `cbos.tenant` | 主键 `id BIGINT`，`code` 唯一，`status IN ('ACTIVE','DISABLED')` | 租户目录，平台初始租户 `id=1, code='default'` |
| `cbos.tenant_user` | 唯一 `(tenant_id, cloudbase_uid)`；`role_code` 与 `status` 有 CHECK；`tenant_id` 外键 | 员工身份映射，唯一角色 |
| `cbos.store_user` | 唯一 `(tenant_id, store_id, user_id)`；`user_id` 外键 `tenant_user.id` 级联删除 | 门店级授权 |
| `cbos.login_log` | `login_type IN ('PASSWORD','WECHAT')`、`status IN ('SUCCESS','FAILED')`；`(tenant_id, ip, created_at)` 与 `(tenant_id, user_name, created_at)` 索引 | 登录审计流水 |

- `tenant_user`、`store_user`、`login_log` 启用 `ENABLE + FORCE ROW LEVEL SECURITY`，策略 `tenant_isolation` 使用 `current_setting('app.current_tenant', true)::bigint`（依据：`packages/database/schema/0010_tenant_auth_domain.sql`）。
- **已知偏差**：当前环境 PG 表 owner 与 `service_role` 均具备 `rolbypassrls`，RLS 不构成真正的隔离边界；RPC 与业务查询必须显式按 `tenant_id` 过滤（依据：`packages/development-plan-merchant-platform.md` 阶段 0 核查记录）。

### 3.2 租户 RPC（SECURITY DEFINER）

`0011_tenant_auth_rpc.sql` / 增量 `0050_tenant_auth_rpc.sql` 定义 7 个函数，全部固定 `search_path = pg_catalog, cbos`、撤销 PUBLIC、仅授予 `service_role`：

- `tenant_auth_resolve(p_cloudbase_uid)`：返回 `tenantId/roleCode/status/userName/storeIds`（仅 ACTIVE）。
- `tenant_user_list(p_tenant_id, p_keyword, p_limit, p_offset)`：分页检索，不返回手机号。
- `tenant_user_upsert(p_tenant_id, p_cloudbase_uid, p_user_name, p_mobile, p_role_code)`：建档/更新，角色白名单校验。
- `tenant_user_disable(p_tenant_id, p_cloudbase_uid)`：禁用并保护最后一个 ACTIVE `platform_admin`。
- `tenant_role_assign(p_tenant_id, p_cloudbase_uid, p_role_code, p_store_ids)`：更新角色并重建门店授权。
- `tenant_login_log_insert(...)` / `tenant_login_log_list(...)`：登录流水写入与分页。

### 3.3 旧认证对象退役

`migrations/0051_retire_legacy_auth.sql` 删除旧 `cbos.users` / `cbos.roles` / `cbos.permissions` / `cbos.usermeta` 表与 16 个旧 `auth_dir_*` / `auth_admin_*` RPC；旧认证表定义、`0049_role_matrix.sql`、权限码种子（`0001_auth_seed.sql`、模块 `0001_permissions.sql`）与旧文档集合（`auth_sessions` 等）均已清除。权限矩阵不再存数据库，以 `packages/contracts/permission.ts` 为唯一事实来源。

---

## 4. 权限矩阵

18 个权限码：`config:manage`、`content:read|update`、`site:read|update`、`system:log|user|role`、`product:read|update`、`order:read|update`、`payment:read|update`、`scene:read|update`、`agent:read|update`（依据：`packages/contracts/permission.ts`）。

| 角色 | 权限 |
|---|---|
| `platform_admin` | 全部 18 个 |
| `tenant_owner` | 全部 18 个 |
| `store_manager` | `content:read/update`、`site:read/update`、`product:read/update`、`order:read/update`、`scene:read/update`（10 个） |
| `cashier` | `product:read`、`order:read/update`、`scene:read`（4 个） |
| `finance` | `agent:read`、`order:read`、`payment:read/update`（4 个） |
| `support` | `agent:read`、`order:read`、`product:read`、`scene:read`、`system:log`（5 个） |

- 角色固定 6 个且不接受自定义角色；后台 `Roles` 页为只读矩阵展示（依据：`apps/src/pages/Roles/index.tsx`）。
- 服务端与前端共用同一矩阵：业务守卫按请求所需权限码判定 `identity.permissions.includes(required)`，前端 `permissionLoader` 仅作体验控制（依据：`cloudfunctions/*/middleware/guards.ts`、`apps/src/cloudbase/guards.ts`）。

---

## 5. 安全约束

- 所有身份判断 fail-closed：Bearer 缺失、令牌窗口不符、网关核验失败、`tenant_auth_resolve` 异常或返回非 ACTIVE 均视为未认证（依据：`packages/fn/tenant-auth.ts`、`packages/fn/tenant-session.ts`）。
- 不记录令牌、uid 明文以外不需要的敏感字段；登录流水存储用户名、IP、UA，不存储密码或令牌（依据：`cloudfunctions/auth/routes/tenant.ts`）。
- 网关核验缓存键为令牌 SHA-256（30 秒短 TTL、上限 500），防止频繁调用；缓存命中仍校验候选 uid 一致（依据：`packages/fn/tenant-session.ts`）。
- 所有 HTTP 云函数响应携带 `API_SECURITY_HEADERS` 与 `X-Request-Id`（CSP `frame-ancestors 'none'`、HSTS preload、`Permissions-Policy`）（依据：`packages/fn/security-headers.ts`）。
- 来源白名单通过各函数 `*_ALLOWED_CIDRS`、限流通过 `createRateLimiter` 守卫实施；`options` 管理面可叠加管理密钥（`OPTIONS_ADMIN_KEY`）。
- `tenant_id` 一律取自身份（`/auth/currentUser` 与全部管理端点），请求体不可覆写；唯一例外为匿名 `/auth/internal/loginReport` 使用 `DEFAULT_TENANT_ID = 1`。

---

## 6. 配置

| 变量 | 用途 |
|---|---|
| `CLOUDBASE_ENV_ID` | 环境 ID，网关核验 URL 与构建注入 |
| `CLOUDBASE_REGION` | 云函数区域（可选） |
| `CLOUDBASE_APIKEY` | 服务端 API Key，租户 RPC 与日志写出（`cloudfunctions/auth/function.config.ts` 必填 `envKeys`） |
| `OPTIONS_ENCRYPTION_KEY` / `OPTIONS_ADMIN_KEY` | `options` 函数加解密主密钥与管理 Bearer 密钥 |
| `VITE_API_URL` / `VITE_API_BASE` | 前端网关地址与前缀（同源 `/api` 可留空） |
| `VITE_PUBLISHABLE_KEY` | CloudBase Web SDK publishable key（`.env.local`） |

- 旧变量 `AUTH_SESSION_KEY`、`CSRF_TOKEN_SECRET`、`VITE_REFRESH_ENABLED`、`REFRESH_ENABLED`、会话 TTL / 限流调优项已从 `.env.example`、各函数 `function.config.ts` 与初始化脚本中移除（依据：`.env.example`、`apps/scripts/cloudbase-init.ts`）。
- `cloudbase:init` 自动生成的随机密钥现为 `OPTIONS_ENCRYPTION_KEY`、`OPTIONS_ADMIN_KEY`、`CLOUDBASE_MASTER_KEY`、`CLOUDBASE_MASTER_KEY_NEXT`。

---

## 7. 测试与验证

- 单元测试：`tenant-auth.test.ts`（令牌窗口、候选 uid、状态与角色校验 9 项）、`tenant-routes.test.ts`（9 端点 401/403/400/409/503 与日志写入 11 项）、`guards.test.ts`（管理密钥与 Bearer 守卫）、`route-guards.test.ts`（前端守卫与并发恢复）、`bearer-client.test.ts`（认证头注入）、`permission-matrix.test.ts`（矩阵与边界）。
- 命令基线：`pnpm run typecheck`、`pnpm run lint`、`pnpm run test`、`pnpm run cloudbase:build`、`pnpm run cloudbase:verify`。
- 线上冒烟口径：`POST /product/public/products/list` 200；`POST /product/products/list` 携带无效 Bearer 返回 401；`POST /auth/currentUser` 无 Bearer 返回 401；`POST /auth/session` 等旧路径返回 404；`POST /options/admin/list` 无密钥返回 401。

---

## 8. 代码索引

```text
packages/fn/tenant-auth.ts       Bearer 解析、令牌窗口、tenant_auth_resolve 映射与权限注入
packages/fn/tenant-session.ts    网关 uid 核验（30s 缓存）、租户 RPC、身份解析装配
packages/contracts/permission.ts 18 权限码与 ROLE_PERMISSION_MATRIX
packages/shared-types/roles.ts   ROLE_CODES / RoleCode / ROLE_NAMES
cloudfunctions/auth/
├─ index.ts / function.config.ts / route-path.ts / middleware/context.ts / lib/{config,response}.ts
└─ routes/tenant.ts              currentUser、loginReport、tenantUser/*、role/*、loginLogs
cloudfunctions/*/middleware/guards.ts  createSessionGuard / createAdminGuard / createAuthGuard（Bearer）
apps/src/cloudbase/{token-reader.ts,provider.tsx,guards.ts,session.ts,context.ts,auth.ts}
apps/src/services/auth.service.ts   currentUser / reportFailure / sessionCheck
apps/src/utils/request.ts          getAuthHeaders 注入 Bearer
packages/http/http-client.ts       getAuthHeaders + 401 恢复链
packages/database/{schema/0010,0011,migrations/0048,0050,0051}*.sql
__tests__/{tenant-auth,tenant-routes,guards,route-guards,bearer-client,permission-matrix}.test.ts
```

文档与代码冲突时以代码为准并按 [docs/index.md](./index.md) 同步修订。
