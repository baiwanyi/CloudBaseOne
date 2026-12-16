# Auth 模块安全自检表

> 版本：1.0
> 日期：2026-12-16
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
| 401 幂等恢复 | `request.ts` 401 时探测会话，有效则重建缓存幂等重试一次；并发共用单例锁 | 已实现并注册于 `main.tsx` |
| 开放重定向防护 | `useLogin.safeRedirect` 仅接受站内绝对路径；`guards.ts` 重定向目标经 encodeURIComponent | 代码审查 |
| 服务端资源鉴权 | Auth 端点本身为登录入口，不直接暴露业务资源；业务端点由各自模块 AuthGuard 保护 | 设计如此； Options 管理端点鉴权见其自检表 |

## 5. 未实施 / 待补项

| 项目 | 状态 | 说明 |
|---|---|---|
| 邮箱 OTP 登录 | 已实现 | 经 `signInWithOtp({ email, options: { shouldCreateUser: false } })` 发码，保留返回的 `verifyOtp` 闭包（内部携带 verification_id）校验；60s 重发冷却；仅登录已有账号，不自动注册；换票走 `provider='email'` |
| 管理面按 uid 核验的长期密钥 | 不再需要 | 采用用户 access_token 调 `/auth/v1/user/me` 的网关复核，无腾讯云静态密钥；`lib/admin-verifier.ts` 解析响应 uid 必须一致 |
| 用户资料与权限查询 | 已实现（PostgreSQL + RPC） | 迁移 `database/migrations/0001_auth_domain.sql` 建表，`0002_auth_directory_rpc.sql` / `0003_auth_directory_record.sql` 通过 SECURITY DEFINER RPC 暴露给 `service_role`（撤销 PUBLIC）；`lib/pg-directory.ts` 经 `app.rdb()` 调用，不依赖 `PG_DSN` |
| 封禁文档主键 | 已修复 | `doc-store.ts` 将维度与作用域键规范化为 `[A-Za-z0-9_-]` 并限制总长 ≤128，避免冒号等非法字符触发 `DB_INVALID_DOC_ID` |
| 线上端到端验证 | 已通过（2026-12-17） | 临时账号实测 SDK 登录 → `/auth/cloudbase/login` 换票 → HttpOnly/Secure/SameSite=Strict Cookie → `/auth/session` 资料一致 → `/auth/logout` 登出成功 |
| 改密会话联动 | 已实现 | 客户端 SDK `resetPasswordForOld` 改密成功后调 `POST /auth/password`（会话 + CSRF 校验），服务端 `revokeByUid` 吊销该 uid 全部会话并清 Cookie；改密入口在账号设置弹窗。删除用户批量吊销端点仍未独立暴露，管理用户时复用 `revokeByUid` |
| MFA / 扫码登录 | 未实施 | 方案列为后续阶段 |
| 生产端到端联调 | 已执行（2026-12-17） | 临时账号实测 SDK 登录、换票、会话探测与登出全链路通过；测试账号与测试数据已清理 |
| 用户/权限表执行 | 已完成 | `0001`–`0003` 迁移与种子已通过 MCP 应用至目标环境 PostgreSQL；`auth_dir_*` RPC 仅 `service_role` 可执行 |

## 6. 本轮验证结果

| 检查 | 结果 |
|---|---|
| `pnpm typecheck` | 通过 |
| `pnpm lint` | 通过 |
| `pnpm test` | 通过（89 项，含 Auth 验签 18 + 会话/封禁 20 + 用户目录 11 + 路由 5 + 守卫 8 + 其他） |
| `pnpm build` | 通过（仅既存 chunk 体积警告） |
| `tsc6 -p cloudfunctions/auth/tsconfig.json` | 通过 |
