# Auth 模块安全自检表

> 版本：1.1
> 日期：2026-12-22
> 范围：认证云函数 `cloudfunctions/auth/` 与前端登录/守卫链路。
> 说明：本表按安全机制逐项核对实现与验证状态；未实施项明确标注，不以"计划中"充当已落实。

## 1. 凭据与令牌保护

| 检查项 | 实现 | 验证 |
|---|---|---|
| 会话凭据仅存 HttpOnly Cookie | `session.ts` 的 `buildSessionCookie` 恒带 HttpOnly+Secure+Path；sid 为 32 字节随机串 | 单测「Cookie 含 HttpOnly/Secure/Path」「sid 为 64 位十六进制且不重复」通过 |
| 前端零凭据落盘 | `auth/session.ts` 仅存白名单字段；`token-store.ts` 只存 CSRF Token，`request.ts` 注释明确不读写凭据 | 代码审查：sessionStorage 无 sid/token 键 |
| SDK access_token 一次性换票 | `authService.cloudbaseLogin` 仅在 Bearer 头传 token，换票后不缓存 | 代码审查：`useLogin.finishLogin` 未持久化 token |
| 服务端验签不信任本地解码 | `verify.ts` 解码 uid 并校验时窗后，调用网关 `GET /auth/v1/user/me` 复核令牌，返回 uid 必须与解码一致；任一异常返回 null | 单测 18 项覆盖伪造 token、uid 漂移、不存在、异常、时窗越界全部通过；2026-12-17 线上换票实测通过 |
| 网关核验无静态密钥 | `admin-verifier.ts` 使用用户 access_token 调 `/auth/v1/user/me` 并校验 `sub/user_id`；不依赖腾讯云长期密钥 | 代码审查 + 4 项解析单测；线上 login 换票通过 |

## 2. 会话与 CSRF

| 检查项 | 实现 | 验证 |
|---|---|---|
| CSRF 恒定时间比较 | `session.ts` 用 runtime 的 `hmacSha256Hex` + `isEqualDigest` 按 sid 派生 | 单测「正确 token 通过」「错误/跨 sid token 拒绝」通过 |
| 会话滑动续期 | `resolveAndRenew` 剩余 TTL 低于阈值时续期并刷新 Cookie，不换 uid | 单测「低于阈值续期」「过期会话拒绝」通过 |
| 会话可服务端吊销 | `revokeSession` / `revokeByUid` 置 revoked，解析时拒绝 | 单测「撤销/过期/批量吊销/重复吊销幂等」通过 |
| Cookie 跨站策略 | 同源 SameSite=Strict、跨站 SameSite=None，均 Secure | 单测「跨站用 None」「过期 Cookie 清空值」通过 |
| Set-Cookie 由服务端白名单输出 | 仅 handler 经 scope.cookie 意图设置，出口 `resolveResponseHeaders` 输出 | 代码审查：`index.ts` 无其他 Cookie 写入点 |

## 3. 输入校验与限流封禁

| 检查项 | 实现 | 验证 |
|---|---|---|
| 换票入参校验 | 验签 uid 须与请求 uid 严格一致；provider/uid 为非空字符串；Bearer 必填 | 代码审查：`routes.ts` cloudbaseLogin |
| 封禁作用域键规范化 | `normalizeScopeKey` 将非 `[A-Za-z0-9_-]` 字符替换为下划线，截断 128 位 | 单测「冒号与分隔符被规范化」通过 |
| 双维度封禁计数 | IP（默认 10 次）与账号（默认 5 次）独立计数，5 分钟窗口，封禁 30 分钟 | 单测「达阈值封禁」「到期解封」「双维度独立」「成功清封禁」通过 |
| 系统异常不静默吞 | 验签、封禁、核验异常均显式处理，fail-closed；无 `catch {}` 降级放行 | 代码审查 + 负向测试 |
| 请求超时与退避 | `request.ts` 默认 10s 超时、指数退避、4xx 不重试 | 代码审查：`request.ts` |

## 4. 鉴权边界

| 检查项 | 实现 | 状态 |
|---|---|---|
| 前端路由守卫 | `guards.ts` 的 authLoader/permissionLoader 探测会话并校验权限码，未登录跳登录、越权跳 403 | 已实现 |
| 权限码集中定义 | `packages/contracts/permission.ts` 提供 options:read/update，前后端共用 | 已实现 |
| 401 幂等恢复 | `request.ts` 401 时优先轮换刷新令牌、失败再探测会话，有效则重建缓存幂等重试一次；并发共用单例锁，裸 fetch 带 5s 超时；恢复失败同步撤销服务端会话 | 已实现并注册于 `main.tsx` |
| 开放重定向防护 | `oauth-bridge.logic.ts` 的 `safeRedirectTarget` 按同源 URL 校验并拒绝反斜杠/控制字符，登录与 OAuth 回调共用；`guards.ts` 重定向目标经 encodeURIComponent | 单测覆盖反斜杠与换行绕过 |
| 服务端资源鉴权 | Auth 端点本身为登录入口，不直接暴露业务资源；业务端点由各自模块 AuthGuard 保护 | 设计如此； Options 管理端点鉴权见其自检表 |

## 5. 未实施 / 待补项

| 项目 | 状态 | 说明 |
|---|---|---|
| 邮箱 OTP 登录 | 已实现 | 经 `signInWithOtp({ email, options: { shouldCreateUser: false } })` 发码，保留返回的 `verifyOtp` 闭包（内部携带 verification_id）校验；60s 重发冷却；仅登录已有账号，不自动注册；换票走 `provider='email'` |
| 管理面按 uid 核验的长期密钥 | 不再需要 | 采用用户 access_token 调 `/auth/v1/user/me` 的网关复核，无腾讯云静态密钥；`lib/admin-verifier.ts` 解析响应 uid 必须一致 |
| 用户资料与权限查询 | 已实现（PostgreSQL + RPC） | 迁移 `database/migrations/0001_auth_domain.sql` 建表，`0002_auth_directory_rpc.sql` / `0003_auth_directory_record.sql` 通过 SECURITY DEFINER RPC 暴露给 `service_role`（撤销 PUBLIC）；`lib/pg-directory.ts` 经 `app.rdb()` 调用，不依赖 `PG_DSN` |
| 封禁文档主键 | 已修复 | `lockout.ts` 将作用域键无损摘要为 64 位十六进制，维度前缀规范化为 `[A-Za-z0-9_-]`，总长 ≤128，既满足文档 ID 白名单又避免字符替换碰撞 |
| 线上端到端验证 | 已通过（2026-12-17） | 临时账号实测 SDK 登录 → `/auth/cloudbase/login` 换票 → HttpOnly/Secure/SameSite=Strict Cookie → `/auth/session` 资料一致 → `/auth/logout` 登出成功 |
| 改密会话联动 | 已实现 | 客户端 SDK `reauthenticate().updateUser` 改密成功后调 `POST /auth/password`（会话 + CSRF + 同 uid SDK Bearer 校验），服务端 `revokeByUid` 吊销该 uid 全部会话并清 Cookie；联动失败不误报改密失败并强制重登。删除用户批量吊销端点仍未独立暴露，管理用户时复用 `revokeByUid` |
| MFA / 扫码登录 | 未实施 | 方案列为后续阶段 |
| 生产端到端联调 | 已执行（2026-12-17） | 临时账号实测 SDK 登录、换票、会话探测与登出全链路通过；测试账号与测试数据已清理 |
| 用户/权限表执行 | 已完成 | `0001`–`0003` 迁移与种子已通过 MCP 应用至目标环境 PostgreSQL；`auth_dir_*` RPC 仅 `service_role` 可执行 |

## 6. 认证安全机制（2026-12-22 增补，2026-12-23 加固）

| 检查项 | 实现 | 验证 |
|---|---|---|
| 分布式接口限流 | `rate-limit.ts` 复用框架 `createTtlCache` 做拒绝快通道，计数经 `AuthStore.consumeRateWindow` 条件更新原子自增；作用域键为无损摘要；全局限流包裹全部端点；存储异常 fail-closed | 单测 10 项覆盖窗口判定、原子计数、键摘要、放行回源、拒绝缓存、异常拒绝；路由层 429/503 测试通过 |
| 登录端点限流闸门 | `/cloudbase/login`、`/local/login`、`/login/failure`、`/refresh` 均按 IP 限流，超限返回 429 + `RATE_LIMITED`；来源 IP 不可识别或存储异常返回 503 | 路由单测覆盖超限拒绝、按 IP 隔离、来源缺失与存储异常 |
| 票据服务端强制撤销 | `ticket-revoke.ts` 仅存 `sha256` 指纹，登出时撤销当前 Bearer 票据，换票验签注入撤销钩子；存储异常抛 `AuthStorageError` 由入口归一为 503（fail-closed） | 单测 8 项覆盖指纹不可逆、撤销查询、缓存、幂等、异常拒绝；verify 撤销钩子 2 项通过 |
| 本地身份源 | `local-auth.ts` scrypt 自描述哈希（N=2^15、随机盐、恒时比较、畸形哈希 fail-closed），用户名 ASCII 白名单且排除连续点，建号经主键冲突保证原子性，用户不存在与密码错误同返回 null 防枚举 | 单测 11 项覆盖哈希自描述、恒时校验、白名单、防枚举、明文不落库、重复建号 |
| 本地登录端点 | `POST /auth/local/login` 走封禁闸门 + 本地校验 + 建会话，与换票同构；本地用户存 `auth_local_users` | 路由单测 3 项覆盖入参校验、成功建会话、失败计数 |
| 一次性刷新令牌轮换 | `refresh.ts` 令牌自包含 jti 前缀，库内只存摘要；存储层 CAS 原子消费防并发重放；重放触发家族全量吊销；轮换撤销旧会话、沿用家族绝对寿命；`/auth/refresh` 默认关闭（需 `REFRESH_ENABLED=true` 且已列入部署变量清单） | 单测 12 项覆盖签发、一次性消费、CAS、家族吊销、绝对寿命、篡改/过期/格式拒绝；路由单测覆盖 404/401/403/轮换/重放 |
| 双 HttpOnly Cookie 承载 | 框架 `cloudfunctionone` 扩展 `HttpResponse.headers` 支持 `string \| readonly string[]`，`index.ts` 一次输出 `wbo_sid` 与 `wbo_refresh` 两条 `Set-Cookie`；均为 HttpOnly+Secure，跨站 SameSite=None 且需精确 `AUTH_CORS_ORIGINS` 白名单 | 框架测试 5 项覆盖数组校验、多条 Set-Cookie、writeResponse；cloudbaseone 路由单测覆盖换票双 Cookie、登出双过期 Cookie 与跨站拒绝 |
| 刷新令牌前端零落盘 | 刷新令牌只存 HttpOnly Cookie，前端不读写；401 恢复调 `/auth/refresh` 由浏览器自动携带 Cookie，裸 fetch 带 5s 超时，轮换后更新 csrfToken/user；恢复失败同步撤销服务端会话 | 代码审查：`token-store.ts` 仅存 CSRF；`main.tsx` 恢复链无凭据字段；`provider.tsx` 使用 `persistence: 'none'` |
| 改密联动刷新令牌 | `/auth/password` 要求会话 + CSRF + 同 uid 的 SDK Bearer 令牌，按 uid 限流并输出 info 级脱敏审计；网关 `/auth/v1/user/me` 提供 `updated_at` / `password_changed_at` 时与会话建号基准比对做强核验；在 `revokeByUid` 同时 `revokeRefreshTokensByUid`，并下发过期 `wbo_refresh` Cookie | 单测与路由测试覆盖时间戳解析、强核验通过/拒绝、按 uid 限流与全量吊销 |

## 7. 本轮验证结果

| 检查 | 结果 |
|---|---|
| `pnpm typecheck` | 通过 |
| `pnpm lint` | 通过 |
| `pnpm test` | 通过（23 文件 248 项，含限流 10 + 票据撤销 8 + 本地身份 11 + 刷新令牌 12 + 网关更新时间解析 5 + 路由加固边界） |
| `cloudfunctionone` typecheck / lint | 通过 |
| `cloudfunctionone` test | 551/552 通过；唯一失败 `__tests__/unit/sdk-core.test.ts:35` 为既有问题（期望 GATEWAY 而 cloudsdkone 默认 CLOUD_API），与本次改动无关 |
| `pnpm build` / `pnpm cloudbase:build` | 均通过；构建日志确认 `REFRESH_ENABLED` 等已列入 `auth` 可选注入清单 |

## 8. 托管注册运维 Runbook

本底座不开放自助注册：`signInWithOtp` 固定 `shouldCreateUser: false`，由 CloudBase Auth 托管身份创建，与 `local-auth.ts` 的本地身份源保持隔离。开通新账号流程：

1. **创建身份**：在 CloudBase Auth 控制台或 MCP `manageAppAuth` 创建用户（邮箱或手机号 + 密码），并开启对应登录方式。
2. **首次登录建号**：用户经 SDK 登录并完成 `/auth/cloudbase/login` 换票时，`ensureUser` 通过 `auth_dir_ensure_user` 幂等写入 `cms.users`，`role_key` 为 `NULL`，按 `toRoleKey` 回退为 `user` 角色、无任何管理权限。
3. **授予角色**：由管理员在 `cms.users` 设置 `role_key` 为 `admin`（取权限字典全量）或自定义角色（在 `cms.roles.permissions` JSONB 数组配置权限码，见 `packages/contracts/permission.ts`）。
4. **权限生效**：`/auth/session` 与业务云函数每次实时经 `auth_dir_user_record` / `auth_dir_role_permissions` RPC 查询权限码，无需清缓存；用户重新登录或刷新页面即可获得新菜单。

## 9. 依赖版本与稳定版升级回归闸门

- 当前三仓（`cloudbaseone` / `cloudsdkone` / `cloudfunctionone`）统一锁定 `@cloudbase/js-sdk` `4.1.0-beta.4`。官方文档说明 v4 仍为 Beta，npm `latest` 是 v3（正式环境推荐 v3）；但本底座已绑定 v4 的 GoTrue 认证（`signUp`/`verifyOtp`/`updateUser`）、`app.rdb().rpc()` 与 GATEWAY 文档库语义，回退 v3 需重写认证与数据访问层，因此不回退。
- **触发条件**：v4 发布稳定版；与「V4 稳定版后复查四类 bug 成因」合并为一次升级回归，避免重复操作。
- **回归清单**：三仓统一升级锁文件 → `pnpm typecheck` / `lint` / `test` / `build` / `cloudbase:build` → 认证端到端回归（换票、会话探测、刷新轮换、登出家族吊销、改密强核验、限流与封禁 CAS、`_expireAt` TTL）→ 复查四类成因（默认接入模式、生产错误码判定、限流异常区分、日志采集级别）→ 同步锁文件与文档。
