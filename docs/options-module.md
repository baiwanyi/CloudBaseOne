# Options 系统配置模块落地方案

> 版本：0.4（落地中）
> 日期：2026-12-16
> 定位：为 Webian React One 底座新增统一的系统配置中心，替换参考项目中断裂的两套 options 实现。
> 当前状态：P0 契约、P1 数据层、P2 后端云函数已实施并落在本仓库；前端落地代码以《apps 框架底座说明》为准。
> 存储基线：当前环境为 CloudBase 云函数 + 文档数据库，无 Redis、无 PostgreSQL；存储统一采用 `cb_options` 文档集合。
> 实际落点：后端 = 本仓库 `cloudfunctions/options/`（含预设、校验、存储、加解密、缓存、审计、三面路由）；前端 = 本仓库 `extensions/modules/options/`（P4 待实施）。
> 跨仓依赖：沿用 merchant / zhaipress 消费端范式——整个 `cloudbaseone` 作为单一 workspace 包引入（`pnpm-workspace.yaml` 的 `'../cloudbaseone'` + 依赖声明 `"cloudbaseone": "workspace:*"`），云函数从 `cloudbaseone/sdk`、`cloudbaseone/runtime/*`、`cloudbaseone/device-auth/crypto`、`cloudbaseone/config` 导入。`cloudbaseone` 根 `package.json` 的 `exports` 补 runtime/device-auth 入口，框架源码零改动；TS 经 exports 解析，Vitest 通过 `vitest.config.ts` 的 alias 与精确 include 隔离软链内的框架测试。

---

## 0. 现状基线与方案定位

| 维度 | 参考代码（webianone）现状 | 目标底座（webianone-react）现状 | 本方案决策 |
|---|---|---|---|
| 数据模型 | 前端 `ConfigItem` 行模型 vs 后端 `kv_cache` KV 模型，互不兼容 | 无 | 统一为 `options` 集合文档模型，前后端共用一套契约 |
| 存储 | NoSQL `kv_cache`，`value: any`，先查后写 | 无数据库目录 | CloudBase 文档数据库 `options` 集合，`key` 唯一索引，`tenantId` 强制注入 |
| 预设 | 前端硬编码 `CONFIG_PRESETS`（约 45 项，含默认值/可选值/加密标记） | 无 | 上移为前后端共享契约，服务端校验以契约为准 |
| 加密 | 仅 UI 脱敏，无 AES 实现 | 无 | 补齐 AES-256-GCM，密钥经云函数环境变量注入 |
| 缓存 | 30s TTL / 500 条 LRU / 写即更新 / 无跨实例失效 | 无 | 沿用语义，按租户分桶，写后真正 `clearCache` |
| 端点 | 仅 `POST /options/batch`、`/options`、`/batch-set`、`GET /site/meta` | 无云函数 | 按 README 端点约定新建 `admin./public./internal.` 三层级 |

**适用范围**：站点级、租户级的非结构化或小结构化配置（站点元信息、分页大小、支付/微信/通知参数、代理规则、CloudRun 定价、密码策略等）。**不纳入**：基础设施密钥（CloudBase SecretId/SecretKey、数据库凭证）仍走服务端环境变量，业务密钥加密后入集合。

---

## 1. 模块目标与适用范围

- **目标**：提供「预设驱动、分组展示、服务端权威校验、敏感值加密、可审计、可缓存、租户隔离」的统一配置中心，替换参考代码中断裂的两套实现。
- **能力边界**：配置增删改查/启停/分组读取、公开白名单读取、服务端内部读取、默认值初始化、加密存储、审计日志、缓存失效、数据迁移。
- **不在范围**：租户任意代码执行、配置热更新推送（沿用缓存 TTL + 写后失效）、跨实例共享缓存（环境无 Redis，不做）、配置审批工作流（如需另立模块）。

---

## 2. 整体架构与模块划分

```text
config/options-presets.ts       预设定义（唯一事实源，纯数据，前后端共享）
        ↓ 依赖
packages/contracts（待建）       OptionPreset / OptionDto / 权限码 / 端点契约
        ↓                       ↓
cloudfunctions/options（待建）   controller(zod) → service(加密/CAS/缓存/审计) → repository(文档库+tenantId)
        ↓ HTTP 网关
apps/src/services/options.service.ts   ← 薄封装 request<T> + unwrapApiResponse
        ↓
apps/src/hooks/useOptions*.ts    useQuery / useMutation（queryKey: ['options', ...]）
        ↓
extensions/modules/options/     module.ts + pages/index.tsx + index.page.ts（约定式路由）
        ↑ 消费方（同级依赖 service，不依赖页面）
usePagination / useSiteMeta / 支付 / 登录策略 / CloudBase config
```

**落点说明**（基于新底座现有机制）：

| 层 | 目录 | 职责 |
|---|---|---|
| 预设 | `config/options-presets.ts` | 声明 key、分组、类型、默认值、可选值、加密标记、TTL、读取作用域 |
| 契约 | `packages/contracts/`（新建） | DTO/类型/权限码/端点路径常量，禁依赖任何运行时 |
| 服务 | `apps/src/services/options.service.ts` | 仅 URL 包装，禁止前端做权威校验或解密 |
| Hooks | `apps/src/hooks/useOptions*.ts` | 查询/变更状态管理，统一 `invalidateQueries` |
| 页面 | `extensions/modules/options/` | 列表、分组表单、secret 脱敏展示；`index.page.ts` 声明 `isMenu: true`，首期不填 `permission` |
| 后端 | `cloudfunctions/options/`（新建） | 按 README 端点约定与 CloudBase 云函数规范实现 |

> 提醒：新底座 `AppSidebar` 按 `permissionKeys` 过滤菜单，但守卫直通不写会话。首期 `permission` 留空，待 P6 守卫链路打通后启用；后端 `AuthGuard` 从一开始就必须校验 `options:read` / `options:update`。

---

## 3. 配置项数据结构与存储方式

### 3.1 集合与文档模型

集合名：`options`（独立集合，不与 `kv_cache` 混用，避免控制面与运行时数据耦合）。

```ts
interface OptionDoc {
    _id?: string
    key: string
    value: string              // 明文或 enc:v1:iv:tag:ciphertext
    type: OptionValueType
    group: string
    desc: string | null
    status: number             // 1 启用 / 0 禁用
    isEncrypted: boolean
    isSystem: boolean          // 预设内置项，禁删
    version: number            // 乐观锁 CAS
    tenantId: string           // 租户隔离，所有查询强制注入
    createdAt: number          // 毫秒时间戳
    updatedAt: number
}
```

**索引策略**：

- `key` 建唯一索引（复合 `tenantId + key` 优先，若多租户），替代旧项目「先查后写」易产生重复文档的写法。
- `tenantId + group` 建普通索引，支撑分组列表查询。
- `status` 建普通索引，支撑启用项筛选。

### 3.2 预设契约（单一事实源）

```ts
export type OptionValueType = 'string' | 'text' | 'select' | 'secret' | 'number' | 'boolean' | 'json'
export type OptionScope = 'public' | 'internal' | 'secret'

export interface OptionPreset {
    key: string
    group: string
    desc: string
    valueType: OptionValueType
    defaultValue?: string
    candidates?: readonly string[]
    encrypt: boolean
    scope: OptionScope
    cacheTtlMs?: number         // 短 TTL，如支付开关 5000；不填走默认 30s
    noCache?: boolean           // 强一致配置，完全跳过缓存
}

export interface OptionDto {
    key: string
    value: string              // secret 恒为空串，永不下发明文
    valueType: OptionValueType
    group: string
    desc: string | null
    status: number
    isEncrypted: boolean
    version: number
}
export type OptionGroupMap = Record<string, OptionDto[]>
```

- `scope` 区分读取边界：`public`（白名单，登录前可读）、`internal`（仅服务端云函数间调用）、`secret`（管理端脱敏展示 + 服务端解密使用）。
- `GROUP_LABELS` 补齐旧代码缺失的 `cloudrun`、`password_policy`，避免分组名回退为英文 key。

### 3.3 加密格式与密钥管理

- 算法：AES-256-GCM；存储串格式 `enc:v1:<base64(iv)>:<base64(tag)>:<base64(ciphertext)>`，`v1` 为算法版本前缀，便于后续轮换。
- 主密钥经云函数环境变量注入（如 `OPTIONS_ENCRYPTION_KEY`），禁止下发前端、禁止硬编码、禁止默认回退值；密钥缺失时写 secret 直接失败并告警，不降级为明文。
- 审计日志写入前经脱敏中间件处理 `value/after`（复用旧项目 `SENSITIVE_KEYS` 正则思路，递归深度上限 5，长字符串截断）。

---

## 4. 默认值与校验规则

| 规则 | 服务端（权威） | 前端（体验） |
|---|---|---|
| key 存在性 | 必须命中预设契约，否则 400 | 从预设单选列表选取，禁止自由输入 |
| key 格式 | `1 ≤ length ≤ 128`，`^[a-z][a-z0-9_]*$` | 同契约，即时提示 |
| 值类型 | 按 `valueType` 校验；`select` 必须属于 `candidates`；`number` 非负可解析；`boolean` 仅 `true/false` | 候选徽章/开关限制输入 |
| 值大小 | 序列化后 ≤ 64KB（沿用旧 `MAX_VALUE_SIZE`） | 字数提示 |
| 批量 | `keys ≤ 100`；写入 `entries 1–50` 且 key 去重（`Set.size === length`） | 一次性提交上限提示 |
| 默认值 | 仅由 seed 初始化写入，**不在读取时回落**；缺 key 按 scope 返回 `null` 或显式错误 | 表单 placeholder 展示默认值 |
| 加密项编辑 | 留空保持原密文不变；非空才重新加密 | secret 字段打开时清空、列表显示占位图标 |

> 旧代码 `password_*`、`page_size='20'`、`cloudbase_region='ap-guangzhou'` 等约 35 项默认值统一收敛到预设契约的 `defaultValue`，由 seed 一次性写入。

---

## 5. 读写与持久化流程

**写链路（管理端）**：
`页面 → optionsService → 网关 → admin.options.* → AuthGuard(权限码+租户) → zod 校验(服务端预设为准) → Service(加密/CAS version/状态机) → Repository(强制注入 tenantId，文档库 SDK) → 写 cms_audit_log → clearCache → 返回脱敏 OptionDto`

**读链路**：

- 管理端全量：`admin.options.listGrouped` → 查 `status=1` → 按 `group` 分组 → secret 值置空 → 返回 `OptionGroupMap`。
- 公开读：`public.options.batch` → 仅接受 `scope='public'` 白名单 key（沿用旧 `PUBLIC_OPTION_KEYS`：`site_appname/site_author/site_email/site_description/site_keywords/page_size/cloudbase_env_id/retention_policy`）→ 非白名单静默忽略，阻断匿名枚举。
- 服务端内部读：`internal.options.get` → 供支付、登录策略等云函数使用，按 scope 解密；不对外暴露。

**缓存策略**：

- 进程内 `Map` + 30s TTL + 500 条 LRU，按 `tenantId` 分桶；读不刷新位置，写即更新，写后主动 `clearCache(tenantId, key)`。
- 预设中 `cacheTtlMs` 覆盖默认 TTL，`noCache: true` 直接回源。
- 回源用文档库 `$in` 一次批量查多个 key，成本极低，TTL 可设 10–30s。
- 多实例各自独立，写后失效只作用于当前实例，其他实例靠 TTL 自然过期——这是无 Redis 环境下的最终一致，可接受。

**并发控制**：`version` 乐观锁 CAS——更新时 `where({ key, version })` 匹配，失败返回 409，前端提示刷新后重试。

---

## 6. 与主程序及其他模块的交互接口

| 端点 | 权限 | 入参 | 出参 | 消费方 |
|---|---|---|---|---|
| `admin.options.listGrouped` | `options:read` | — | `OptionGroupMap` | 系统配置页 |
| `admin.options.create` | `options:update` | `{key,value,valueType,group,desc?}` | `OptionDto` | 新增配置 |
| `admin.options.update` | `options:update` | `{key,value,valueType,group,desc?,version}` | `OptionDto` | 编辑（CAS） |
| `admin.options.delete` | `options:update` | `{key}` | `void` | 删除（内置项拒绝） |
| `admin.options.toggleStatus` | `options:update` | `{key,status}` | `OptionDto` | 启停 |
| `public.options.batch` | 公开（白名单） | `{keys: string[]}` | `Record<string,string\|null>` | `usePagination`、`fetchSiteMeta`、CloudBase config |
| `internal.options.get` | 内部 | `{key,tenantId}` | `{value,scope}` | 支付/通知/密码策略等服务端模块 |

- 前端 `request<T>` 默认 10s 超时、`credentials: 'include'`、写操作带 CSRF；service 层零业务逻辑。
- 页面统一 `queryKey: ['options', 'grouped']` / `['options','detail',key]`，变更后 `invalidateQueries({ queryKey: ['options'] })`。
- 按 README 约定，需取消竞态时用 `createApiClient().request({ requestId })`。

---

## 7. 异常与边界情况处理

| 场景 | 处理 |
|---|---|
| key 不存在 | 公开读返回 `null`；管理端抛 `ApiBizError`，不静默吞 |
| 并发写冲突 | CAS 失败返回 409，前端提示刷新重试，不掩盖为 500 |
| 值超限 / 批量超限 | 400，错误信息指明字段与上限 |
| secret 留空编辑 | 保持原密文不变，不写 `*SECRET*` 占位符（纠正旧代码做法） |
| 加密密钥缺失 | 拒绝写 secret，日志告警，不降级明文 |
| 权限不足 / 跨租户 | 403 / Repository 查不到返回 404，避免泄露资源存在性 |
| 缓存与库不一致 | 写后主动失效；读异常时记日志并回源，不静默吞错误 |
| 请求竞态 | 按 requestId 取消旧请求 |

> 禁止旧代码 `catch {}` 静默吞异常的做法——降级只在预期条件（缓存未命中）触发，系统异常必须可观测。

---

## 8. 兼容性与版本迁移策略

（应明确要求保留；仅针对真实存在的旧数据迁移，不额外臆造兜底逻辑。）

1. **迁移对象**：旧 `kv_cache` 集合中的配置项文档（`key/value/created_at/updated_at`）。
2. **迁移脚本**：`database/migrations/<ts>_migrate_options_from_kv.ts`，支持 `--dry-run` 与断点重跑；按 `key` upsert 到 `options` 集合，按预设判定 `value_type`，`encrypt=true` 的 key 先加密再写入，补齐 `group/desc/status/isSystem/version/tenantId`。
3. **键名兼容**：保留旧公开键名（`site_appname` 等 8 个）继续可读；`GROUP_LABELS` 与预设覆盖旧全部 key，禁止孤儿 key。
4. **对账校验**：迁移后比对数量、抽样解密验证、公开白名单可读性验证；失败项输出清单人工介入，不自动丢弃。
5. **前端模型切换**：`ConfigItem`（含 `id/status`）→ `OptionDto`（以 `key` 为主标识，保留 `version`）；页面 rowKey 仍用 `key`，`toggleStatus` 改用 `key`。
6. **回滚**：迁移前快照 `kv_cache`；回滚脚本按快照恢复，期间暂停配置写操作。
7. **不做的兼容**：不保留旧 `getAllGrouped/create/edit/del/toggleStatus` 前端假想端点作为长期别名——迁移窗口内一次性适配，窗口结束即移除。

---

## 9. 分阶段实施步骤与验收标准

| 阶段 | 交付物 | 验收标准（可验证） |
|---|---|---|
| P0 契约冻结 | `config/options-presets.ts`、contracts 类型/权限码/端点常量 | `pnpm typecheck` 通过；预设覆盖旧全部 key；契约测试断言 key 唯一、scope 合法 |
| P1 数据层 | `options` 集合索引、seed、Repository 封装 | seed 可重复执行；Repository 负向测试：租户 A 查不到租户 B 配置；默认值齐全 |
| P2 后端云函数 | `cloudfunctions/options/`（controller/service/repo）、加密工具、缓存、审计 | 契约测试通过；secret 明文零出现在响应/日志；CAS 并发测试通过；`clearCache` 生效验证 |
| P3 前端服务层 | `apps/src/services/options.service.ts` + `index.ts`、hooks | `pnpm typecheck`/`pnpm lint` 通过；useQuery/useMutation 各有用例；请求超时与错误归一验证 |
| P4 管理页面 | `extensions/modules/options/` 全套 | 约定式路由自动生成；列表/分组/secret 脱敏/启停/删除可用；`pnpm lint` 无新增违规 |
| P5 消费方接入 | `usePagination`、`fetchSiteMeta`、支付/密码策略改为读新端点 | 公开白名单端点登录前可读；非白名单 key 返回空；端到端集成测试通过 |
| P6 迁移与安全验收 | 迁移脚本执行、权限守卫打通、安全自检表 | 对账零差异；权限负向测试（越权 403/404）；`pnpm test` 全部通过；产物构建通过 |

---

## 10. 职责边界与依赖关系（汇总）

- **预设契约**只描述「有哪些配置、怎么校验」，不含运行时逻辑；**后端**是校验与解密的唯一权威，**前端**只做展示与体验校验。
- **service 层**零业务判断，**hooks 层**只管状态与缓存失效，**页面**只管交互；消费方直接依赖 service，不反向依赖页面。
- **依赖方向**：`预设 → 契约 → 云函数 → service → hooks → 页面`；消费方平行于页面依赖 service，无循环依赖。
- **安全边界**：密钥不出服务端、公开读走白名单、租户隔离靠 Repository 强制注入 `tenantId`、审计全量记录、错误不吞。
