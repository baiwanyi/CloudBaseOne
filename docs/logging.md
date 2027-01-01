# 日志与审计设计方案（Logging & Audit）

| 元数据 | 值 |
|---|---|
| 状态 | 已实施 |
| 版本 | 1.0.0 |
| 日期 | 2026-12-23 |
| 范围 | `packages/fn/`、`packages/contracts/`、`cloudfunctions/{auth,content,options,system,auditor}/`、`apps/src/{services,hooks}/`、`apps/src/pages/Logging/`、`scripts/cloudbase-init.ts`、`packages/database/seeds/0002_menu_seed.sql`、`__tests__/logging.test.ts` |
| 事实来源 | 以生效代码为准；文档与代码冲突时按 [docs/index.md](./index.md)「文档与代码一致性约定」处理 |
| 复用来源 | `e:/Revisions/webianone`（主设计来源）、`e:/Revisions/shop.dev`（字段与阈值参考）、`e:/Revisions/shop.wxamp`（业务流水范式） |

> 文中「必须 / 禁止 / 应当 / 可以」按 RFC 2119 语义解释；涉及现状的条款后以 `（依据：<代码位置>）` 标注。

---

## 1. 项目概述

### 1.1 背景与目标

`CloudbaseOne` 是基于 React 与 CloudBase 云函数的统一应用底座，当前已落地认证、系统配置与内容三个云函数。底座具备统一 API 包络、请求 ID、权限守卫与完成钩子，但缺少跨函数的日志与审计体系：仅 `options` 云函数输出结构化请求日志（配置写历史落 PG `cbos.system_config_history`）（依据：`cloudfunctions/options/lib/telemetry.service.ts:27-54`），`auth` 与 `content` 未接入完成钩子，登录日志与日志查询能力均为空白。

本方案的目标是：以最小改动复用底座既有完成钩子与 CloudBase 文档库，建立统一的**访问审计、操作/错误/安全日志、登录日志、日志查询导出、失败兜底告警**能力，为安全审计、故障定位与运维监控提供可信数据源。

### 1.2 设计原则

| 原则 | 落地方式 |
|---|---|
| 契约先行 | 日志分类、字段、集合名与端点路径集中声明，前后端共用 `packages/contracts/` |
| 复用底座 | 复用 `cloudfunctionone/runtime` 的 `onCompleted`、`shouldAwaitCompletion`、`sanitizeText`、`runSideEffectSafely`，不另起日志框架 |
| 旁路不阻断 | 日志写入异常一律降级并输出可观测摘要，绝不影响已生成的业务响应 |
| 正文不落库 | 请求体、响应体、令牌与密钥原文禁止进入任何日志；变更审计只记录业务方显式提供的安全摘要 |
| 幂等与自动过期 | 日志文档以 `requestId` 派生幂等主键，带 `_expireAt` 由数据库 TTL 自动清理 |
| 采集可见 | 日志摘要统一以 `console.info` 输出结构化单行 JSON，与 CLS 仅采集 info 级 stdout 的约定一致 |

### 1.3 术语表

| 术语 | 含义 |
|---|---|
| 完成钩子 | `cloudfunctionone/runtime` 的 `onCompleted`，在响应渲染前触发，入参不含请求体与响应体 |
| 旁路写入 | 在业务响应之外异步或 await 执行的日志落库，失败只降级 |
| 四类系统日志 | `operation`（变更操作）、`error`（未处理异常）、`security`（守卫拒绝）、`access`（每请求审计） |
| V4 包络 | 统一响应 `{code?, message?, result?, requestId}`；失败只带 `code`、`message`、`requestId` |
| 失败队列 | 日志落库失败时的暂存集合，由定时哨兵读取并输出告警 |

---

## 2. 方案设计思路

### 2.1 总体分层

```mermaid
flowchart LR
    A[HTTP 请求] --> B[defineFunction / runtime 编排]
    B --> C[onCompleted 完成钩子]
    C --> D[日志编排器 createCompletionLogger]
    D --> E[脱敏与文本净化]
    E --> F[DatabaseService 写入 cb_* 集合]
    F -->|写入失败| G[cb_audit_failed_queue]
    G --> H[auditor 定时哨兵告警]
    D --> I[console.info 结构化摘要 → CLS]
    F --> J[日志查询 / 详情 / 导出 API]
    J --> K[前端日志控制台]
```

- **采集层**：由 `onCompleted` 统一提供 `scope`、`result`、`method`、`path`，响应前完成（依据：`cloudfunctionone/packages/runtime/src/middleware/app-factory.ts:30-79`）。
- **编排层**：按动作类型与状态码分流至四类系统日志，并决定是否触发登录日志与失败队列。
- **脱敏层**：用户可控文本统一过 `sanitizeText`；敏感键黑名单递归清洗对象摘要。
- **存储层**：复用 `cloudsdkone` 的 `DatabaseService`，集合名统一声明于 `packages/fn/logging.constants.ts`。
- **消费层**：服务端查询/导出 API 与前端四 Tab 控制台，告警由哨兵与轮询消费。

### 2.2 请求完成链路

```mermaid
sequenceDiagram
    participant C as 客户端
    participant R as runtime (defineFunction)
    participant H as onCompleted
    participant L as createCompletionLogger
    participant D as DatabaseService
    participant S as console.info / CLS
    C->>R: HTTP 请求（含 requestId 生成）
    R->>R: 守卫链 → 路由分发 → 异常归一
    R->>H: CompletionInput{scope, result, method, path}
    H->>L: runCompletion(input)
    L->>S: 单行 JSON 请求摘要（info 级）
    alt 写请求且 status < 400 或异常或守卫拒绝
        L->>D: 写 operation / error / security 日志
        D-->>L: 成功或失败
        opt 落库失败
            L->>D: 写 cb_audit_failed_queue
            L->>S: info 级失败摘要（含错误码）
        end
    end
    L-->>H: 完成（shouldAwaitCompletion = true）
    H-->>R: 响应渲染
    R-->>C: V4 四字段包络
```

### 2.3 复用边界

| 层级 | 范围 | 来源与处理方式 |
|---|---|---|
| 直接复用设计 | 日志分类模型、集合字段、脱敏键黑名单与长度/深度上限、CSV 公式注入防护、前端四 Tab 结构 | `webianone/cloudbase/middleware/{operation-log,audit-log}.ts`、`log.service.ts`、`login-log.service.ts`、`apps/src/pages/system/OperationLogs.tsx`；`shop.dev` 的 `OperationLog`/`LoginLog` 索引与 IP/用户名告警阈值 |
| 改造移植 | 路由解析、操作日志构造、脱敏函数、登录日志、查询/详情/导出/清理、失败队列哨兵、前端日志页 | 存储层改为 `cloudsdkone` 的 `DatabaseService`，响应改为 V4 四字段包络，鉴权改为底座权限码 |
| 不复用 | `getAdminDb()` RunCommands、CLI 终端日志、小程序 `server-runtime`、NestJS 拦截器与 Prisma、MySQL 业务流水表 | 与底座架构或当前业务范围不符；`shop.wxamp` 的 `wbo_stock_logs` 幂等流水范式仅作未来业务域参考 |

### 2.4 关键设计决策

| 决策 | 理由 |
|---|---|
| 以 `onCompleted` 为唯一采集入口，不新增全局中间件 | 工厂已保证 `requestId` 与 `startedAt` 最早生成、守卫与异常均进入同一出口，且 `CompletionInput` 天然不含正文（依据：`app-factory.ts:219-281`） |
| 直接 await 单条写入，不移植批量缓冲 | `webianone` 的 10 条/5s 缓冲在云函数实例可能冻结时会丢日志；底座已支持 `shouldAwaitCompletion: true` 在响应前完成写入 |
| 统一写入 CloudBase 文档库，不新增通用日志表 | 与 `options` 审计的既有存储一致，可用 `_expireAt` 自动过期；PG 侧 `cms_audit_log` 保留为治理表，不重复建设 |
| 登录失败上报仅记录流水 | 客户端上报的 `username` 可伪造，不据此封禁账号（依据：`cloudfunctions/auth/routes/tenant.ts` 的 `/auth/internal/loginReport`，匿名写 `FAILED` 流水） |
| 存储异常与限流异常分离 | 日志写入或限流计数器故障必须输出独立错误码与 info 级原因，禁止伪装成「请求过于频繁」或静默降级 |

---

## 3. 功能模块划分与说明

### 3.1 模块总览

| 编号 | 模块 | 职责 | 归属位置 | 阶段 |
|---|---|---|---|---|
| M1 | 完成钩子与请求日志编排 | 统一接入三个云函数，输出请求摘要并分流四类系统日志 | `packages/fn/` | P0 |
| M2 | 脱敏与文本净化 | 控制字符清洗、截断与敏感键递归遮盖 | `packages/fn/` | P0 |
| M3 | 操作/错误/安全日志 | 构造并写入 `operation`、`error`、`security` 记录 | `packages/fn/`、`cloudfunctions/system/` | P0/P1 |
| M4 | 访问审计日志 | 每请求写入 `access_logs` 等价集合，支撑调用统计 | `packages/fn/` | P1 |
| M5 | 登录日志 | 成功/失败登录记录与分页查询（PG `cbos.tenant_userlogin_log`） | `cloudfunctions/auth/` | P0 |
| M6 | 持久化与集合管理 | `DatabaseService` 封装、幂等主键、TTL、集合自动创建 | `cloudfunctions/system/lib/store.ts` | P0 |
| M7 | 查询/详情/导出/清理 API | 日志管理端点、分页筛选、CSV 导出与保留期清理 | `cloudfunctions/system/`、`packages/contracts/` | P1 |
| M8 | 失败队列与告警哨兵 | 落库失败暂存与定时告警 | `cloudfunctions/system/`、`cloudfunctions/auditor/` | P1 |
| M9 | 前端日志控制台 | 四 Tab 展示、详情与 CSV 导出 | `apps/src/` | P1 |

### 3.2 M1 完成钩子与请求日志编排

接口签名：

```ts
export interface CompletionLogContext {
    readonly scope: RequestScopeBase
    readonly result: DispatchResult<unknown>
    readonly method: string
    readonly path: string
    readonly durationMs: number
    readonly action: string | null
    readonly uid: string | null
    readonly tenantId: string | null
    readonly authMode: string | null
}
export async function runCompletionLog(input: CompletionLogContext, sink: LogSink, skipPaths?: readonly string[]): Promise<void>
```

- `auth`、`content`、`options`、`system` 四个云函数入口统一设置 `shouldAwaitCompletion: true` 与 `onCompleted`，由各入口按自身作用域类型组装 `CompletionLogContext` 并传入 `createLogSink(config)`，避免泛型逆变与类型断言；`options` 现有 `telemetry.service.ts` 收敛为对该函数的调用，配置历史改由 config 域 RPC 事务内写入 `cbos.system_config_history`。
- 请求摘要字段：`requestId`、`action`、`method`、`path`、`status`、`ok`、`durationMs`、`tenantId`、`uid`、`clientIp`、`authMode`；以 `console.info(JSON.stringify(...))` 输出，供 CLS 采集。
- 分流规则：

| 类型 | 触发条件 | 是否可配置跳过 |
|---|---|---|
| `operation` | `POST/PUT/PATCH/DELETE` 且 `status < 400`，且非日志查询端点 | 是（跳过路径集合） |
| `error` | 分发或归一化结果为 5xx，或存在未处理异常摘要 | 否 |
| `security` | 守卫拒绝（401/403/429） | 否 |
| `access` | 每次进入完成钩子的请求 | 是（默认开启） |

### 3.3 M2 脱敏与文本净化

- 复用 `cloudfunctionone/packages/runtime/src/middleware/security/sanitize.ts` 的 `sanitizeText`（控制字符与行分隔符替换为空格、按码点截断，默认 200 字符）清洗所有用户可控文本，防止 CWE-117 日志注入（依据：`sanitize.ts:17-28`）。
- 对象摘要清洗遵循 `webianone` 规则：敏感键黑名单覆盖 `password`、`token`、`secret`、`api_key`、`authorization`、`session_key`、`encrypted_data`、`openid`、`unionid`、`phone_number`、`ticket`、`access_token`、`credential`；递归深度上限 5，长字符串与超长文本按上限截断并置 `[redacted]`。
- 请求体与响应体原文禁止落库；需要记录变更前后摘要时，由业务 handler 经 scope 显式提供已脱敏字段。

### 3.4 M3 操作/错误/安全日志

`OperationLogEntry` 建议结构：

```ts
export type OperationLogType = 'operation' | 'error' | 'security'
export interface OperationLogEntry {
    readonly type: OperationLogType
    readonly requestId: string
    readonly tenantId: string | null
    readonly uid: string | null
    readonly module: string
    readonly action: string
    readonly targetId?: string
    readonly route: string
    readonly ip: string | null
    readonly status: number
    readonly message?: string
    readonly before?: unknown
    readonly after?: unknown
    readonly timestamp: number
}
```

- `module` 与 `action` 由 `method + path` 解析（剥除 `/api` 及挂载前缀），`targetId` 取路径末段资源 ID；解析函数仅处理路径，不读取请求体。
- `error` 与 `security` 类型只写 `message` 摘要（经 `sanitizeText`），不写 `before`/`after`。
- `before`/`after` 为可选能力，仅在业务 handler 显式提供安全摘要时写入；首期可不启用 Diff 展示。

### 3.5 M4 访问审计日志

- 字段：`requestId`、`method`、`path`、`uid`、`clientIp`、`statusCode`、`durationMs`、`timestamp`；不记录请求体与响应体。
- 用于运维监控与调用统计（QPS、错误率、延迟分位、慢请求），替代 `webianone` 中 `access_logs` + `metrics` 的持久化数据源。
- 首期每条请求直接 await 写入；若后续出现高频写入压力，再评估批量写入与退出 flush，不提前引入缓冲复杂度。

### 3.6 M5 登录日志

- 落库时机：登录成功调用 `/auth/currentUser` 后写 `SUCCESS`；前端登录失败上报 `/auth/internal/loginReport` 写 `FAILED`；均写入 PostgreSQL `cbos.tenant_userlogin_log`（依据：`cloudfunctions/auth/routes/tenant.ts`）。
- 写入 RPC `tenant_login_log_insert` 入参：`p_user_name`、`p_openid`、`p_ip`、`p_user_agent`、`p_device_fingerprint`、`p_login_type`（`PASSWORD`/`WECHAT`）、`p_status`（`SUCCESS`/`FAILED`）、`p_failure_reason`；查询 RPC `tenant_login_log_list` 返回 `{ id, userName, ip, loginType, status, failureReason, createdAt }` 分页列表。
- 告警维度：旧 IP 失败计数、封禁与文档库告警集合已随旧会话模块下线；登录失败统计经 `loginLogService.list({ status: "FAILED" })` 走 `/auth/admin/loginLogs` 读取。
- 上报接口 `/auth/internal/loginReport` 写入 PG 登录流水；请求摘要日志由 `packages/fn/logging.ts` 的 `sanitizeText` 截断并清洗 `userAgent`，防日志注入。

### 3.7 M6 持久化与集合管理

- 文档库统一经 `cloudsdkone` 的 `DatabaseService` 访问（依据：`cloudfunctions/system/lib/log-store.ts`）；PG 登录流水经 `RdbService.rpc` 访问 `tenant_login_log_insert` / `tenant_login_log_list`。
- 文档库集合按需创建，与业务文档库既有做法一致。
- 幂等主键：`_id` 由 `requestId` 加作用域前缀派生，重复写入不覆盖；凡按作用域生成 `_id` 的键，作用域名必须先规范化为 `[A-Za-z0-9_-]`，禁止把冒号等分隔符直接拼进文档 ID。

### 3.8 M7 查询/详情/导出/清理 API

| 端点 | 方法 | 权限 | 说明 |
|---|---|---|---|
| `/system/logs` | GET | `system:log` | 按 `type`、`ip`、起止时间分页查询，服务端分页 + 过滤 |
| `/system/logs/:id` | GET | `system:log` | 查询单条详情，返回脱敏后的 `before`/`after` |
| `/system/logs/export` | GET | `system:log` | 按 `_id` 游标分批拉取，白名单字段导出 CSV，防公式注入，按 IP 限流 5 次/60 秒 |

- 所有端点遵循 V4 四字段包络，前端不直接访问数据库集合；请求须携带 CloudBase Auth Bearer 令牌（由 `@apps/utils` 请求层注入），错误码与响应格式由 `createEnvelopeNormalizer` 统一归一。
- 清理能力由 `cleanupLogsByRetention(retentionMonths = 6)` 删除过期文档，与 `_expireAt` TTL 协同；不提供面向前端的删除端点。

### 3.9 M8 失败队列与告警哨兵

- 日志写入或脱敏失败时，将 `kind`、`payload` 摘要、`reason`（`error.code` 与脱敏错误摘要）、`failedAt` 写入 `cb_audit_failed_queue`，同时以 `console.info` 输出失败摘要。
- 哨兵云函数按 `failedAt asc` 分批读取（批次 100），当窗口内失败数达到阈值 10 时输出 info 级 `[auditor][告警]` 日志供监控平台抓取；**记录保留不删除**，等待人工排查。
- 调度方式：后台页面（`apps/src/layouts/AppLayout.tsx`）加载时自动调用 `POST /system/audit/run`（需 `system:log` 权限）；服务端 `cloudfunctions/system/lib/audit-runner.ts` 以文档库 `cb_audit_run_logs` 最近一次运行时间为准执行 24 小时节流，未到窗口直接跳过，实际执行时经 HTTP API 触发 `auditor`，并将每次执行的 `requestId`、起止时间、状态、`scanned`、`alerted` 与脱敏 `reason` 写入 `cb_audit_run_logs`（保留 30 天）。前端 `staleTime` 同为 24 小时，服务端为权威节流。V2 底座不支持原生 timer、共享 PG 无法启用 `pg_cron`，故不使用自动定时调度；亦可按需执行 `SELECT public.trigger_audit_failed_queue();` 或 HTTP API 触发。
- 失败队列与限流/熔断状态完全隔离，禁止把日志存储读写异常吞成限流或降级快照。

### 3.10 M9 前端日志控制台

- 页面：`apps/src/pages/Logging/index.tsx`，由 `apps/src/register/router.ts` 的内置路由表静态登记 `/logs` 路由并声明 `PermissionCode.SYSTEM_LOG`；四 Tab（操作/错误/安全/登录日志）+ CSV 导出按钮，复用 shadcn `Table`、`Tabs`、`Badge`；登录日志 Tab 经 `/auth/admin/loginLogs` 读取 PG 登录流水，不再展示文档库告警横幅。
- 数据层：`apps/src/pages/Logging/hook/useOperationLogs.ts` 使用 TanStack Query，`queryKey` 遵循 `[resource, ...params, 'list']`；`apps/src/services/system.service.ts` 查询系统日志（`/system/logs`）、`login-log.service.ts` 查询登录流水（`/auth/admin/loginLogs`），均经 `@apps/utils/request` 发起请求（Bearer 令牌由请求层注入），禁止组件内直接写 `fetch`。
- 菜单与路由权限由 `packages/database/seeds/0002_menu_seed.sql` 的 `/logs` 菜单项、`apps/src/register/router.ts` 的 `PermissionCode.SYSTEM_LOG` 与后端 `system:log` 守卫共同控制。

---

## 4. 模块间依赖关系

### 4.1 依赖图

```mermaid
flowchart TD
    R["cloudfunctionone/runtime<br/>onCompleted / sanitizeText / runSideEffectSafely"]
    SDK["cloudsdkone<br/>DatabaseService"]
    M1[M1 完成钩子编排]
    M2[M2 脱敏净化]
    M3[M3 操作/错误/安全日志]
    M4[M4 访问审计]
 M5[M5 登录日志]
    M6[M6 持久化与集合管理]
    M7[M7 查询/导出/清理 API]
    M8[M8 失败队列与哨兵]
    M9[M9 前端日志控制台]
    FN["cloudfunctions/{auth,content,options}"]
    AUTH["cloudfunctions/auth"]
    R --> M1
    FN --> M1
    M1 --> M2
    M1 --> M3
    M1 --> M4
    M1 --> M8
    AUTH --> M5
    M5 --> M2
    M3 --> M6
    M4 --> M6
    M5 --> M6
    M8 --> M6
    M6 --> SDK
    M7 --> M6
    M7 --> M2
    M2 --> R
    M8 --> R
    M7 --> M9
```

### 4.2 主要调用链

1. **写入链**：请求 → `defineFunction` → `onCompleted` → `runCompletionLog` → `sanitizeText`/敏感键清洗 → `DatabaseService` → `cb_operation_logs` / `cb_access_logs`。
2. **登录链**：登录成功或失败上报 → `cloudfunctions/auth/routes/tenant.ts` → `tenant_login_log_insert` → `cbos.tenant_userlogin_log`；旧文档库 `cb_login_logs` / `cb_login_alerts` 不再写入且存量已清空，`/system/login-logs` 与 `/system/login-logs/alerts` 端点已移除。
3. **查询链**：`OperationLogs.tsx` → `useOperationLogs` → `system.service.ts` → `GET /logs` → `LogService` → `DatabaseService` → V4 包络。
4. **失败兜底链**：日志写入异常 → `runSideEffectSafely(..., true)` → `cb_audit_failed_queue` + info 级摘要 → `auditor` 定时读取告警。

### 4.3 与现有底座的集成点

| 现有文件 | 集成方式 |
|---|---|
| `cloudfunctions/options/lib/telemetry.service.ts` | 收敛为 `runCompletionLog` 的调用方，保留 `WRITE_ACTIONS` 与审计键语义 |
| `cloudfunctions/options/index.ts` | `onCompleted` 指向统一实现，保留 `shouldAwaitCompletion: true` |
| `cloudfunctions/auth/index.ts`、`cloudfunctions/content/index.ts` | 新增 `onCompleted` 与 `shouldAwaitCompletion: true` |
| `cloudfunctions/auth/routes/tenant.ts` | `/auth/currentUser` 写 SUCCESS、`/auth/internal/loginReport` 写 FAILED 登录流水 |
| `packages/contracts/endpoints.ts`、`permission.ts` | 新增 `LogEndpoint` 与 `system:log` 权限码 |
| `packages/http/http-client.ts` | 不改动内核；失败上报复用 `authService.reportFailure` 通道 |
| `scripts/cloudbase-init.ts` | 部署步骤追加 `system` 与 `auditor` 云函数 |
| `packages/database/seeds/0002_menu_seed.sql` | 追加 `/logs` 菜单项与 `system:log` 权限元数据 |
| `cloudfunctionone/packages/runtime/src/middleware/security/fail-safe.ts` | 如需纳入 CLS 采集，将 `console.error` 摘要统一为 `console.info` 结构化输出 |

---

## 5. 目录结构与文件组织

### 5.1 目标文件树

```text
cloudbaseone/
├─ packages/
│  ├─ fn/
│  │  ├─ index.ts                          # [修改] 导出日志编排、脱敏与存储适配
│  │  ├─ logging.ts                        # [新增] M1/M2/M3/M4 编排与脱敏
│  │  ├─ logging.constants.ts              # [新增] 集合名与保留期常量
│  │  ├─ logging-store.ts                  # [新增] M6 共享日志写入器
│  │  └─ logging.types.ts                  # [新增] 日志分类、条目与摘要类型
│  └─ contracts/
│     ├─ index.ts                          # [修改] 导出日志契约
│     ├─ endpoints.ts                      # [修改] 新增 LogEndpoint
│     ├─ permission.ts                     # [修改] 新增 system:log
│     └─ logging.ts                        # [新增] 前后端共享日志 DTO
├─ cloudfunctions/
│  ├─ auth/
│  │  ├─ index.ts                          # [修改] 接入统一完成钩子
│ │ ├─ routes.ts # [删除] 旧登录日志与告警路由（已迁移至 auth/routes/tenant.ts）
│ │ └─ routes/tenant.ts # [新增] 登录流水（PG tenant_userlogin_log）
│  ├─ content/index.ts                     # [修改] 接入统一完成钩子
│  ├─ options/
│  │  ├─ index.ts                          # [修改] 切换统一完成钩子
│  │  └─ lib/telemetry.service.ts          # [修改] 收敛为统一实现调用
│  ├─ system/                              # [新增] M7 日志查询与审计云函数
│  │  ├─ index.ts / function.config.ts / tsconfig.json / route-path.ts / routes.ts
│  │  ├─ middleware/{context,guards}.ts
│  │  └─ lib/{config,constants,csv,log-store,log.service,response}.ts
│  └─ auditor/                             # [新增] M8 失败队列告警哨兵
│     └─ index.ts / function.config.ts / tsconfig.json
├─ apps/src/
│  ├─ pages/Logging/index.tsx              # [新增] M9 日志控制台页面（内置路由登记）
│  ├─ services/{system.service,login-log.service}.ts   # [新增] 日志查询服务
│ ├─ pages/Logging/hook/useOperationLogs.ts # [新增] 日志查询
│  └─ services/index.ts / hooks/index.ts               # [修改] 统一导出
├─ packages/database/seeds/0002_menu_seed.sql       # [修改] /logs 菜单与权限
├─ scripts/cloudbase-init.ts               # [修改] 部署步骤追加 system / auditor
└─ __tests__/logging.test.ts               # [新增] 脱敏、分流、主键与 CSV 单测
```

### 5.2 文件组织约束

- 新建与实质修改的源文件物理首行必须补充 3–8 行中文 JSDoc 模块注释，覆盖职责描述、复用约定与关键约束（依据：全局头部文档规范）。
- 含 `'use client'` 的 `.tsx` 文件，指令必须置于物理首行，文档注释紧邻其上方且不留空行。
- 缩进统一 4 个空格，字符串单引号，语句末尾不加分号；import 按 `builtin → external → internal → sibling → index → type` 排序，组内字母升序，组间无空行，禁止 `eslint-disable`。
- 公共常量与类型分别归入 `packages/fn/` 与 `packages/contracts/`，云函数业务模块不得自行拼接集合名字符串。

---

## 6. 数据模型与存储约定

### 6.1 集合定义

| 集合名 | 主要字段 | 主键 / 幂等 | 过期策略 |
|---|---|---|---|
| `cb_access_logs` | `requestId, method, path, uid?, clientIp?, statusCode, durationMs, timestamp` | `access_${requestId}_access` | `_expireAt` 30 天 |
| `cb_operation_logs` | `type, requestId, tenantId?, uid?, module, action, targetId?, route, ip?, status, message?, before?, after?, timestamp` | `audit_${requestId}_${type}` | `_expireAt` 6 个月 |
| `cb_audit_failed_queue` | `kind, payload摘要, reason, failedAt` | `failed_${requestId}_${kind}` | 不自动删除，哨兵只读告警 |

- 集合名统一使用 `cb_` 前缀；所有集合按 ADMINONLY 语义仅在云函数侧鉴权访问。
- 查询常用过滤维度：`type + timestamp`、`uid + timestamp`、`clientIp + timestamp`、`timestamp`；日志按 `timestamp desc` 分页。
- 旧 `cb_login_logs` / `cb_login_alerts` 集合已不再写入并已清空；登录流水现写 PostgreSQL `cbos.tenant_userlogin_log`（`/auth/admin/loginLogs` 与 `tenant_login_log_list` 分页查询）。

---

## 7. 安全与可观测性约束

### 7.1 安全设计说明

| 风险 | 控制措施 |
|---|---|
| 日志泄露凭证 | 正文禁止落库；敏感键递归遮盖；`sanitizeText` 清洗控制字符与换行；日志查询接口强制 `system:log` 权限 |
| 日志注入（CWE-117） | 所有用户可控文本入日志前经 `sanitizeText`，上报接口剥离 query 并替换 `\r\n` |
| 文档主键非法 | 按作用域生成 `_id` 前将作用域名规范化为 `[A-Za-z0-9_-]` |
| 导出滥用与公式注入 | `system:log` 鉴权 + 按 IP 限流 5 次/60 秒；CSV 字段以 `= + - @ \t \r` 开头时前置单引号 |
| 限流/熔断掩盖故障 | 日志写入失败独立错误码与 info 级原因，禁止伪装成限流或静默吞成降级快照 |
| 未授权枚举 | 前端不直连集合；所有查询在服务端强制注入 `tenantId` 与权限校验 |

### 7.2 可观测性约定

- 结构化请求摘要、异常摘要与告警摘要统一 `console.info(JSON.stringify(...))`，保证 CLS info 级采集可见。
- 单条日志文本上限 512 字符，敏感对象递归深度上限 5；错误摘要只保留错误码与截断后的原因，禁止输出请求体、令牌与环境变量取值。
- 保留期由 `_expireAt` TTL 自动清理，审计队列保留不删以便人工排查；`cleanupLogsByRetention` 供按需调用。

---

## 8. 分阶段实施路线

| 阶段 | 状态 | 交付内容 | 验收标准 |
|---|---|---|---|
| P0 | 已完成 | M1/M2 统一完成钩子与脱敏；M3 三类系统日志；M5 登录日志落库；M6 集合与幂等写入；`options` 收敛 | 四个云函数请求均有 info 级结构化摘要；写操作与异常可在集合中检索，登录尝试与失败流水写入 PG `cbos.tenant_userlogin_log`；`pnpm typecheck` / `lint` / `test` 通过 |
| P1 | 已完成 | M4 访问审计；M7 查询/详情/导出/清理 API；M8 失败队列与哨兵；M9 前端日志控制台 | `system:log` 鉴权生效，四 Tab 与 CSV 导出可用，导出限流与防公式注入通过负向测试，日志写入失败可在队列中观测 |
| P2 | 待办 | 访问日志指标与监控端点；变更前后 Diff（按业务显式摘要）；保留期清理自动化 | 监控端点输出 QPS/错误率/延迟分位；定时清理按保留期执行 |

---

## 9. 代码索引

| 位置 | 与本方案的关系 |
|---|---|
| `cloudfunctionone/packages/runtime/src/middleware/app-factory.ts` | `onCompleted`、`shouldAwaitCompletion` 编排入口 |
| `cloudfunctionone/packages/runtime/src/middleware/security/{sanitize,fail-safe}.ts` | 文本净化与旁路副作用安全执行 |
| `cloudfunctions/options/lib/{telemetry.service,constants,store}.ts` | 请求日志与 PG config 存储适配 |
| `cloudfunctions/auth/routes/tenant.ts` | 登录流水写入与租户员工/角色管理 |
| `apps/src/utils/device-fingerprint.ts`、`apps/src/pages/Auth/hook/useLogin.ts` | 设备指纹与失败上报前端链路 |
| `packages/http/http-client.ts`、`apps/src/utils/request.ts` | 前端统一请求内核 |
| `packages/fn/logging*.ts`、`packages/contracts/{logging,endpoints,permission}.ts` | 日志编排、脱敏、共享写入器与前后端契约 |
| `cloudfunctions/auth/routes/tenant.ts`、`cloudfunctions/system/`、`cloudfunctions/auditor/` | 登录流水写入、查询/导出 API 与失败哨兵实现 |
| `apps/src/pages/Logging/`、`apps/src/{services,hooks}/` | 前端日志控制台与查询 Hook |
| `__tests__/logging.test.ts`、`__tests__/login-log.test.ts` | 脱敏/分流/CSV 防护与登录日志链路测试 |
| `docs/index.md`、`docs/authentication.md`、`docs/options.md` | 底座规范与文档一致性约定 |
