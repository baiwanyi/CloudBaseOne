# 系统配置规范（Options）

| 元数据 | 值 |
|---|---|
| 状态 | 已实施 |
| 版本 | 1.9.0 |
| 日期 | 2027-01-01 |
| 范围 | `cloudfunctions/options/`、`packages/contracts/options-catalog.ts`、`packages/register/`、`apps/src/services/options.service.ts`、`apps/src/pages/Options/`、`apps/src/hooks/useSiteMeta.ts` |

本文档描述当前代码的功能、结构与用法。

---

## 1. 概述

### 1.1 功能与边界

系统配置中心提供「初始化播种、动态增删、分组展示、服务端权威校验、敏感值加密、可审计、可缓存、租户隔离」的配置管理能力。

`cloudfunctions/options/lib/presets.ts` 由 `packages/contracts/options-catalog.ts` 的 `SYSTEM_OPTION_DEFINITIONS` 生成 29 项初始化预设，包含 `general`（基本信息）与 `image_settings`（图片设置）分组，用于初始化时播种站点元信息、默认语言、云存储图片基础处理参数与缩略图显示尺寸参数。预设**不作为运行时校验白名单**：管理端点支持动态创建任意符合格式的配置键，并通过请求参数声明分组、值类型、默认值、候选值与加密标记，后续新增配置无需修改预设代码或重新部署。

功能边界：

- 基础设施密钥（CloudBase SecretId/SecretKey、数据库凭证）由服务端环境变量提供，不进入配置项；业务密钥加密后存入 `config_value`。
- 动态创建的配置仅内部可见，管理端与服务端可读写；公开读取只放行固定白名单中的非加密键。
- 不做租户任意代码执行、配置热更新推送、跨实例共享缓存、配置审批工作流与存量数据迁移。

### 1.2 术语

| 术语 | 含义 |
|---|---|
| 预设（preset） | `CONFIG_PRESETS` 中的初始化默认配置，含分组、值类型、默认值与读取边界；仅用于播种，不限制运行时键名 |
| 动态配置 | 经 `/options/admin/create` 创建、元数据存于 PG `cbos.system_config` 的配置项，无需改动预设即可增删改查 |
| 作用域（scope） | 公开读取由 PG `cbos.public_option` 运行时白名单决定（初始键由种子 `0016_public_option_seed.sql` 与迁移写入），白名单外一律内部可见；`secret` 标记表示加密落库 |
| 租户主键 | `${tenantId}::${key}`，保证 `(tenantId, key)` 唯一并强制隔离 |
| CAS | 更新/启停时按 `tenantId`、`_id`、`version` 精确匹配，冲突返回 409 `CONFLICT` |
| V4 包络 | 统一响应 `{code?, message?, result?, requestId}`，成功含 `result`，失败含 `code`/`message` |

---

## 2. 架构

### 2.1 分层组件

```mermaid
flowchart TB
    subgraph Client["前端"]
        PAGE["apps/src/pages/Options/OptionsPage.tsx<br/>register/router.ts（permission: OPTIONS_READ）"]
        HOOK["pages/Options/hook/useOptions.ts"]
        SVC["services/options.service.ts<br/>fetchPublicOptions + optionsAdminService"]
        META["apps/src/hooks/useSiteMeta.ts<br/>站点元信息与默认语言"]
    end
    subgraph Gateway["CloudBase 网关 /api/options/*"]
        OPT["cloudfunctions/options/：routes/{admin,public,internal}.ts<br/>middleware/guards.ts + lib/*"]
    end
    subgraph Data["数据层"]
        DOC[("PostgreSQL：cbos.system_config / system_config_history")]
        AUTH[("auth 云函数 + PostgreSQL tenant_users<br/>Bearer 身份解析 + 3 角色权限矩阵")]
    end
    PAGE --> HOOK --> SVC --> OPT
    META --> SVC
    OPT --> DOC
    OPT --> AUTH
    OPT -->|"Bearer 身份解析 + 权限码"| AUTH
```

### 2.2 依赖方向与鉴权通道

- 预设只声明初始化默认值；后端是校验与解密的唯一权威；前端只做展示与交互，不持有管理密钥、不解密 secret。
- 依赖方向：`预设 → 播种 → system_config` 与 `管理端点 → 校验/服务 → PG config_* RPC` 并行；前端只依赖 service → hooks → 页面；对外端点保持 `/options/*` 不变。
- 管理面鉴权双通道：服务端调用使用 `OPTIONS_ADMIN_KEY` / `_NEXT` Bearer；浏览器经 CloudBase Auth SDK 登录并携带 Bearer，由 `createAdminGuard` 经 `tenant_auth_resolve` 映射 `tenant_users` 身份并校验 `config:manage` 权限码。前端管理页使用 Bearer 通道。

---

## 3. 核心流程

### 3.1 写链路

```mermaid
sequenceDiagram
    participant P as 管理页 useOptionsMutations
    participant A as POST /options/admin/*
    participant G as 守卫链
    participant S as options.service
    participant D as cbos.system_config
    P->>A: POST + Bearer + JSON body
    A->>G: CIDR → JSON → IP 限流 → 管理密钥/Bearer 鉴权 → 身份限流 → 租户解析
    G-->>A: OptionsScope（tenantId / authMode / sessionUid / keyId）
    A->>S: zod 校验 → 键名/值校验
    S->>D: config_create / config_update(CAS) / config_toggle / config_delete
    S->>S: docCache.invalidate(tenantId::key)
    A-->>P: V4 成功 {requestId, result: {option}}
    A->>A: onCompleted（info 级日志）；写历史在 RPC 事务内落 system_config_history
```

守卫顺序由 `routes/shared.ts` 的 `adminGuards` 与 `routes/admin.ts` 的 `guards` 组合：`createCidrGuard()` → `createJsonGuard()` → `createRateGuard('public')`（IP 限流前置）→ `createAdminGuard(permission)` → `createRateGuard('admin')` → `createTenantGuard('body')`。

写操作规则：

- `admin.create` 的键按格式校验（长度 1–128、`^[a-z][a-z0-9_]*$`），**不要求命中预设**；可传 `group`（默认 `general`）、`valueType`（默认 `string`）、`defaultValue`、`candidates`、`encrypt`（默认 `false`）、`desc`。`valueType` 取 `string`（text）、`number`、`select`（单选）、`multi_select`（多选）、`text`（textarea）、`secret`（加密类型）；`encrypt=true` 或 `valueType='secret'` 时强制加密落库，返回 DTO 仅见掩码 `******`。
- 动态配置的作用域固定为内部：请求体不接受 `scope`，`/public/batch` 不自动放行新键。
- 编辑 `secret` 时 `value` 留空保持原密文不变，非空按当前配置项加密标记重新加密；值按配置项 `type` 与 `candidates` 校验数值、单选与多选约束。
- `seedOptions` 写入带默认值项时置 `isSystem: true`；删除系统内置项返回 403 `SYSTEM_IMMUTABLE`。
- `POST /options/internal/seed` 由 `pnpm run cloudbase:init` 在云函数部署完成后调用，幂等写入 29 项初始化预设；已存在键跳过不覆盖，返回 `{ created, skipped }`。
- 更新与启停均带 `version` CAS，冲突返回 409 `CONFLICT`。

### 3.2 读链路

| 链路 | 端点 | 鉴权与过滤 | 数据形态 |
|---|---|---|---|
| 管理端分组列表 | `POST /options/admin/list` | `config:manage` + 身份租户 | 经 `config_list` 读取，过滤 `status=1` 并按 `group` 聚合为 `OptionGroupMap`，`secret` 值置 `'******'` |
| 管理端单条读取 | `POST /options/admin/get` | `config:manage` + 身份租户 | 键名格式校验后经 `config_get` 读取；加密项只回固定掩码 `'******'`，不存在返回 404 |
| 公开批量读取 | `POST /options/public/batch` | 无鉴权，仅 IP 限流 + 固定单租户 | 仅放行 `cbos.public_option` 中非加密键（初始键见种子 0016 与 `THUMBNAIL_SIZE_OPTION_KEYS`），其他键静默忽略，白名单加密键回 `null` |
| 公开目录读取 | `POST /options/public/catalog` | 无鉴权，仅 IP 限流 + 固定单租户 | 以 `public_option_list` 动态白名单过滤，排除 `secret` 类型，可按 `group` 筛选，仅回展示元数据 |
| 公开 Schema 读取 | `POST /options/public/schema` | 无鉴权，仅 IP 限流 + 固定单租户 | 按动态白名单键输出 `type`/`enum`/`description`/`default` 描述，供消费端生成表单与类型校验 |
| 服务端内部读取 | `POST /options/internal/get` | 内部 Bearer + CIDR + 固定单租户 | `resolveValue` 解密后返回明文，仅服务端内部流转 |

> 租户由服务端固定为 `FIXED_TENANT_ID`（`packages/contracts/tenant.ts`），请求体/查询串中的 `tenantId` 被忽略，防止跨租户访问。

### 3.3 缓存与并发控制

- 缓存使用 `createTtlCache<OptionDoc | null>`，默认 TTL 30s、上限 500 条，键为 `${tenantId}::${key}`；`null` 表示「记录不存在」也缓存；写操作后 `docCache.invalidate` 对应键。
- 批量读通过 `batchGetDocs` 以 `$in` 一次查询多个 `_id`。
- 多实例缓存各自独立，写后失效仅作用于当前实例，其他实例靠 TTL 过期。
- `preset.cacheTtlMs` 字段已定义但当前未参与缓存 TTL 计算，统一使用 `defaultCacheTtlMs`。

### 3.4 审计与请求日志

```mermaid
flowchart LR
    R["响应就绪"] --> C["onCompleted（shouldAwaitCompletion: true）"]
    C --> L["console.info 结构化单行日志<br/>requestId/action/method/path/status/ok/durationMs/tenantId/authMode"]
    C --> W{"WRITE_ACTIONS？"}
    W -->|是| A["PG config 写 RPC 事务内写入 system_config_history（action/old/new/version/operator）"]
    W -->|否| E["结束"]
```

- 写配置（create/update/toggle/delete）在 PG RPC 事务内写入 `cbos.system_config_history`（`action`、`old_value`/`new_value`、`old_version`/`new_version`、`operator`），不再写文档库审计集合；`secret` 项历史值为密文，请求日志不记录配置值或密钥。
- 操作者取自会话 uid，管理密钥模式取 `admin:<keyId 前 8 位>`；初始化播种记为 `seed`。
- 完成钩子仅输出 `console.info` 结构化单行请求日志（`requestId/action/method/path/status/ok/durationMs/tenantId/authMode`），不含配置值与密钥；429 等可重试错误仍通过 `Retry-After` 响应头回传。

---

## 4. 接口

### 4.1 通用约定

- 成功 `{requestId, result}`（不含 `code`）；失败 `{requestId, code, message}`（不含 `result`）；前端 `unwrapFunctionResponse` 以 `result` 键存在与否判定成败，失败抛 `ApiBizError(code, message)`。
- 全部端点为 `POST` + `application/json`，请求体必须含 `tenantId`（前端固定 `OPTIONS_TENANT_ID = 'default'`）；`parseBody` 以 zod schema 校验，首个非法字段归一为 400 `PARAMS_INVALID`。
- 响应头由 `DEFAULT_SECURITY_HEADERS` 统一输出（CSP、HSTS、X-Content-Type-Options、X-Frame-Options、Referrer-Policy、Cache-Control: no-store）。

### 4.2 OpenAPI 3.1

```yaml
openapi: 3.1.0
info:
  title: CloudbaseOne Options API
  version: 1.5.0
servers:
  - url: /api
security:
  - {}
paths:
  /options/admin/list:
    post:
      summary: 分组读取启用配置项（secret 脱敏为 ******）
      operationId: adminListGrouped
      security:
        - adminBearer: []
        - bearerAuth: []
      requestBody: { $ref: '#/components/requestBodies/TenantOnly' }
      responses:
        '200':
          description: 成功
          content:
            application/json:
              schema:
                type: object
                required: [requestId, result]
                properties:
                  requestId: { type: string }
                  result:
                    type: object
                    properties:
                      groups: { $ref: '#/components/schemas/OptionGroupMap' }
        '401': { $ref: '#/components/responses/Fail' }
        '403': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
  /options/admin/get:
    post:
      summary: 读取单条配置值（服务端解密，仅管理面）
      operationId: adminGet
      security:
        - adminBearer: []
        - bearerAuth: []
      requestBody: { $ref: '#/components/requestBodies/KeyWithTenant' }
      responses:
        '200':
          description: 成功
          content:
            application/json:
              schema:
                type: object
                required: [requestId, result]
                properties:
                  requestId: { type: string }
                  result:
                    type: object
                    required: [key, value]
                    properties:
                      key: { type: string }
                      value: { type: string }
        '401': { $ref: '#/components/responses/Fail' }
        '403': { $ref: '#/components/responses/Fail' }
        '404': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
  /options/admin/create:
    post:
      summary: 动态新增配置（键按格式校验，可声明分组/类型/加密，默认仅内部）
      operationId: adminCreate
      security:
        - adminBearer: []
        - bearerAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [tenantId, key, value]
              properties:
                tenantId: { type: string, minLength: 1 }
                key: { type: string, pattern: '^[a-z][a-z0-9_]*$', minLength: 1, maxLength: 128 }
                value: { type: string, minLength: 1 }
                desc: { type: string }
                group: { type: string, pattern: '^[a-z][a-z0-9_]*$', maxLength: 64, default: general }
                valueType: { type: string, enum: [string, number, select, multi_select, text, secret], default: string }
                defaultValue: { type: string }
                candidates: { type: array, items: { type: string }, maxItems: 50 }
                encrypt: { type: boolean, default: false }
      responses:
        '200': { $ref: '#/components/responses/OptionResult' }
        '400': { $ref: '#/components/responses/Fail' }
        '401': { $ref: '#/components/responses/Fail' }
        '403': { $ref: '#/components/responses/Fail' }
        '409': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
        '500': { $ref: '#/components/responses/Fail' }
  /options/admin/update:
    post:
      summary: 编辑配置（带 version CAS；secret 留空保持原密文）
      operationId: adminUpdate
      security:
        - adminBearer: []
        - bearerAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [tenantId, key, version]
              properties:
                tenantId: { type: string, minLength: 1 }
                key: { type: string, minLength: 1 }
                value: { type: string, description: "可选；secret 留空保持原密文" }
                version: { type: number }
      responses:
        '200': { $ref: '#/components/responses/OptionResult' }
        '400': { $ref: '#/components/responses/Fail' }
        '401': { $ref: '#/components/responses/Fail' }
        '403': { $ref: '#/components/responses/Fail' }
        '404': { $ref: '#/components/responses/Fail' }
        '409': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
  /options/admin/delete:
    post:
      summary: 删除配置（系统内置项禁删）
      operationId: adminDelete
      security:
        - adminBearer: []
        - bearerAuth: []
      requestBody: { $ref: '#/components/requestBodies/KeyWithTenant' }
      responses:
        '200':
          description: "成功，result={key}"
          content:
            application/json:
              schema:
                type: object
                required: [requestId, result]
                properties:
                  requestId: { type: string }
                  result:
                    type: object
                    properties:
                      key: { type: string }
        '401': { $ref: '#/components/responses/Fail' }
        '403': { $ref: '#/components/responses/Fail' }
        '404': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
  /options/admin/toggle:
    post:
      summary: 启停切换（带 version CAS）
      operationId: adminToggle
      security:
        - adminBearer: []
        - bearerAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [tenantId, key, version]
              properties:
                tenantId: { type: string, minLength: 1 }
                key: { type: string, minLength: 1 }
                version: { type: number }
      responses:
        '200': { $ref: '#/components/responses/OptionResult' }
        '401': { $ref: '#/components/responses/Fail' }
        '403': { $ref: '#/components/responses/Fail' }
        '404': { $ref: '#/components/responses/Fail' }
        '409': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
  /options/public/batch:
    post:
      summary: 登录前批量读取公开白名单非加密配置
      operationId: publicBatch
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [tenantId, keys]
              properties:
                tenantId: { type: string, minLength: 1 }
                keys:
                  type: array
                  minItems: 1
                  maxItems: 100
                  items: { type: string, minLength: 1 }
      responses:
        '200':
          description: "成功，result={values: Record<string, string|null>}；非白名单键静默忽略"
          content:
            application/json:
              schema:
                type: object
                required: [requestId, result]
                properties:
                  requestId: { type: string }
                  result:
                    type: object
                    properties:
                      values:
                        type: object
                        additionalProperties:
                          type: [string, 'null']
        '400': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
  /options/public/catalog:
    post:
      summary: 登录前获取公开可消费配置项目录（不含 secret）
      operationId: publicCatalog
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                group: { type: string, minLength: 1, maxLength: 64 }
      responses:
        '200':
          description: "成功，result={items: PublicOptionCatalogItem[]}；仅动态白名单非加密键"
          content:
            application/json:
              schema:
                type: object
                required: [requestId, result]
                properties:
                  requestId: { type: string }
                  result:
                    type: object
                    properties:
                      items:
                        type: array
                        items:
                          type: object
                          properties:
                            key: { type: string }
                            group: { type: string }
                            desc: { type: string }
                            valueType: { type: string }
        '400': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
  /options/public/schema:
    post:
      summary: 登录前获取公开配置项的 JSON Schema 描述
      operationId: publicSchema
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                keys:
                  type: array
                  minItems: 1
                  maxItems: 100
                  items: { type: string, minLength: 1, maxLength: 128 }
      responses:
        '200':
          description: "成功，result={items: PublicOptionSchemaItem[]}；非白名单键静默忽略"
          content:
            application/json:
              schema:
                type: object
                required: [requestId, result]
                properties:
                  requestId: { type: string }
                  result:
                    type: object
                    properties:
                      items:
                        type: array
                        items:
                          type: object
                          properties:
                            key: { type: string }
                            type: { type: string, enum: [string, number] }
                            description: { type: string }
        '400': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
  /options/internal/get:
    post:
      summary: 服务端内部读取单个配置值（secret 解密后返回）
      operationId: internalGet
      security:
        - internalBearer: []
      requestBody: { $ref: '#/components/requestBodies/KeyWithTenant' }
      responses:
        '200':
          description: 成功
          content:
            application/json:
              schema:
                type: object
                required: [requestId, result]
                properties:
                  requestId: { type: string }
                  result:
                    type: object
                    required: [key, value]
                    properties:
                      key: { type: string }
                      value: { type: string }
        '401': { $ref: '#/components/responses/Fail' }
        '403': { $ref: '#/components/responses/Fail' }
        '404': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
  /options/internal/seed:
    post:
      summary: 幂等播种初始化预设（已存在键不覆盖）
      operationId: internalSeed
      security:
        - internalBearer: []
      requestBody: { $ref: '#/components/requestBodies/TenantOnly' }
      responses:
        '200':
          description: "成功，result={created: number, skipped: number}"
          content:
            application/json:
              schema:
                type: object
                required: [requestId, result]
                properties:
                  requestId: { type: string }
                  result:
                    type: object
                    required: [created, skipped]
                    properties:
                      created: { type: integer }
                      skipped: { type: integer }
        '401': { $ref: '#/components/responses/Fail' }
        '403': { $ref: '#/components/responses/Fail' }
        '429': { $ref: '#/components/responses/Fail' }
components:
  securitySchemes:
    adminBearer: { type: http, scheme: bearer, description: "OPTIONS_ADMIN_KEY / _NEXT，常量时间比较" }
    internalBearer: { type: http, scheme: bearer, description: "内部管理密钥，常量时间比较" }
    bearerAuth: { type: http, scheme: bearer, description: "CloudBase Auth access_token" }
  requestBodies:
    TenantOnly:
      required: true
      content:
        application/json:
          schema:
            type: object
            required: [tenantId]
            properties:
              tenantId: { type: string, minLength: 1 }
    KeyWithTenant:
      required: true
      content:
        application/json:
          schema:
            type: object
            required: [tenantId, key]
            properties:
              tenantId: { type: string, minLength: 1 }
              key: { type: string, minLength: 1 }
  responses:
    OptionResult:
      description: "成功，result={option: OptionDto}"
      content:
        application/json:
          schema:
            type: object
            required: [requestId, result]
            properties:
              requestId: { type: string }
              result:
                type: object
                properties:
                  option: { $ref: '#/components/schemas/OptionDto' }
    Fail:
      description: 失败包络，code 与 message 见 4.3
      content:
        application/json:
          schema: { $ref: '#/components/schemas/V4Error' }
  schemas:
    V4Error:
      type: object
      required: [requestId, code, message]
      properties:
        requestId: { type: string }
        code: { type: string }
        message: { type: string }
    OptionDto:
      type: object
      required: [key, value, valueType, group, desc, status, isEncrypted, version]
      properties:
        key: { type: string }
        value: { type: string, description: "secret 恒为 ******，明文不出网" }
        valueType: { type: string, enum: [string, number, select, multi_select, text, secret] }
        group: { type: string }
        desc: { type: [string, 'null'] }
        defaultValue: { type: string }
        candidates: { type: array, items: { type: string } }
        status: { type: integer, description: "1 启用 / 0 禁用" }
        isEncrypted: { type: boolean }
        version: { type: integer }
    OptionGroupMap:
      type: object
      additionalProperties:
        type: array
        items: { $ref: '#/components/schemas/OptionDto' }
```

### 4.3 错误码

| code | HTTP 状态 | 触发场景 |
|---|---|---|
| `BAD_REQUEST` / `PARAMS_INVALID` | 400 | 请求体非 JSON 对象、zod schema 校验失败或键名/值不合法 |
| `AUTH_MISSING` / `AUTH_INVALID` | 401 | 缺少管理凭据、Bearer 无效或身份失效 |
| `AUTH_FORBIDDEN` | 403 | CIDR 不在白名单、权限码不足或删除系统内置项 |
| `NOT_FOUND` | 404 | 路由未命中或配置项不存在 |
| `METHOD_NOT_ALLOWED` | 405 | 路径命中但方法不允许 |
| `PAYLOAD_TOO_LARGE` | 413 | 请求体超过运行时上限或配置值超过 64KB |
| `CONTENT_TYPE_INVALID` | 415 | 写请求未使用 `application/json` |
| `CONFLICT` | 409 | `KEY_DUPLICATE` 或 `VERSION_CONFLICT` 映射 |
| `RATE_LIMITED` | 429 | 限流超限，附 `Retry-After` 头 |
| `INTERNAL_ERROR` | 500 | 未处理异常或 `ENCRYPT_KEY_MISSING`；只回固定文案，不回显数据库错误 |

---

## 5. 数据模型

### 5.1 预设与类型定义

`cloudfunctions/options/lib/types.ts` 定义的数据结构：

```ts
type OptionValueType = 'string' | 'number' | 'select' | 'multi_select' | 'text' | 'secret'
type OptionScope = 'public' | 'internal' | 'secret'

interface OptionPreset {
    key: string; group: string; desc: string; valueType: OptionValueType
    defaultValue?: string; candidates?: readonly string[]
    encrypt: boolean; scope: OptionScope
    cacheTtlMs?: number
    noCache?: boolean
}

interface OptionDoc {
    _id?: string; key: string; value: string; type: OptionValueType
    group: string; desc: string | null; defaultValue?: string; candidates?: readonly string[]
    status: number; isEncrypted: boolean; isSystem: boolean; version: number
    tenantId: string; createdAt: number; updatedAt: number
}

interface OptionDto {
    key: string; value: string; valueType: OptionValueType
    group: string; desc: string | null; defaultValue?: string; candidates?: readonly string[]
    status: number; isEncrypted: boolean; version: number
}
type OptionGroupMap = Record<string, OptionDto[]>
```

`cloudfunctions/options/lib/validation.ts` 的校验规则：键名长度 1–128、正则 `^[a-z][a-z0-9_]*$`，**不要求命中预设**；值非空且 UTF-8 字节数 ≤ 64KB；`number` 须为有限数值；`select` 按 `candidates` 校验单选值；`multi_select` 按逗号拆分并逐项校验非空与 `candidates`；批量键 1–100 且无重复。分组名在 `createSchema` 中按同样正则与 64 字符上限校验。

### 5.2 PG 表与主键

| 表 | 唯一键 | 用途 | 说明 |
|---|---|---|---|
| `cbos.system_config` | `(tenant_id, config_key)` | 配置项（`config_value` 存明文或 AES-256-GCM 密文、`value_type`、`group_key`、`candidates`、`status`、`is_encrypted`、`is_system`、`version`） | 启用 ENABLE + FORCE RLS（`tenant_isolation` 策略使用 `app.current_tenant`） |
| `cbos.system_config_history` | `id BIGSERIAL` | 写操作历史（`action`、`old_value`/`new_value`、`old_version`/`new_version`、`operator`） | 启用 ENABLE + FORCE RLS |

旧文档库集合 `cb_options` / `cb_options_audit_logs` 不再读写（`schema/0004_config.sql`、`0054` 已迁到 PG）。应用层缓存键仍为 `${tenantId}::${key}`。

### 5.3 加密与脱敏

- AES-256-GCM，使用 `cloudfunctionone/device-auth/crypto` 的 `encryptSecret` / `decryptSecret`，密文格式 `v1:iv:tag:data`。
- `OPTIONS_ENCRYPTION_KEY` 为必填主密钥，`OPTIONS_ENCRYPTION_KEY_NEXT` 为轮换下一槽；解密按顺序尝试双槽，全部失败视为密文损坏；密钥缺失时写 secret 抛 `ENCRYPT_KEY_MISSING` → 500 固定文案，不降级明文。
- 创建时 `encrypt=true` 或 `valueType='secret'` 均置 `doc.isEncrypted=true`；`toDto` 与 `readAdminOptionValue` 对加密项返回 `maskSecret() = '******'`，明文不出网。

### 5.4 公开白名单

公开白名单运行时以 PG `cbos.public_option` 为准（种子 `0016_public_option_seed.sql` 与迁移写入站点基础键、`IMAGE_PROCESS_OPTION_KEYS` 的 15 个图片处理键与 `THUMBNAIL_SIZE_OPTION_KEYS` 的 4 个缩略图尺寸键；`PUBLIC_OPTION_KEYS` 仅保留为初始键清单常量）。`batchPublicValues` 按 `public_option_list` 返回的键集合与 `is_encrypted=false`、`status=1` 双重过滤，非白名单静默忽略，白名单加密键回 `null`。新增公开键有两条无需重部署的通道：创建配置时传 `isPublic: true`，或在 `/options` 管理页「公开配置」弹窗/`POST /options/admin/public-keys` 执行 `grant`/`revoke`；仅非加密且启用的配置项可授权。

### 5.5 预设选项与默认值

`cloudfunctions/options/lib/presets.ts` 的 `CONFIG_PRESETS` 共 29 项，归入 `general`（基本设置）与 `image_settings`（图片设置）分组；`GROUP_LABELS` 声明这两个分组。`—` 表示未声明默认值或候选值；`encrypt=是` 的项前端仅见掩码 `******`。

| 键名 | 说明 | 类型 | 默认值 | 候选值 | 作用域 | 加密 |
| --- | --- | --- | --- | --- | --- | --- |
| `site_appname` | 站点应用名称（公开元信息） | `string` | `CloudbaseOne` | — | `public` | 否 |
| `site_slogan` | 站点口号（公开元信息，显示在页面标题中） | `string` | `又一个 CloudbaseOne 站点` | — | `public` | 否 |
| `site_author` | 站点作者（公开元信息） | `string` | `Baiwanyi` | — | `public` | 否 |
| `site_description` | 站点描述（公开元信息） | `string` | `基于 CloudBase 的应用底座` | — | `public` | 否 |
| `site_keywords` | 站点关键词（公开元信息） | `string` | `CloudBase,应用底座` | — | `public` | 否 |
| `default_lang` | 默认语言 | `select` | `zh-CN` | `zh-CN / en` | `public` | 否 |
| `image_thumbnail_mode` | 图片缩放模式 | `select` | `off` | `off / scale / width / max / force` | `public` | 否 |
| `image_thumbnail_width` | 缩放宽度或百分比（scale 1~1000，其余 1~10000） | `number` | `0` | — | `public` | 否 |
| `image_thumbnail_height` | 缩放高度（max/force 1~10000） | `number` | `0` | — | `public` | 否 |
| `image_crop_mode` | 图片裁剪模式 | `select` | `off` | `off / cut / crop` | `public` | 否 |
| `image_crop_width` | 裁剪目标宽度（1~10000） | `number` | `0` | — | `public` | 否 |
| `image_crop_height` | 裁剪目标高度（1~10000） | `number` | `0` | — | `public` | 否 |
| `image_crop_offset_x` | 自定义裁剪水平偏移（0~9999） | `number` | `0` | — | `public` | 否 |
| `image_crop_offset_y` | 自定义裁剪垂直偏移（0~9999） | `number` | `0` | — | `public` | 否 |
| `image_crop_gravity` | 缩放裁剪锚点 | `select` | `center` | `center / north / south / east / west / northwest / northeast / southwest / southeast` | `public` | 否 |
| `image_rotate` | 顺时针旋转角度（0~360） | `number` | `0` | — | `public` | 否 |
| `image_format` | 目标图片格式（src 保持原格式） | `select` | `src` | `src / jpg / png / webp / gif / bmp` | `public` | 否 |
| `image_quality` | 绝对质量（1~100，仅 JPG/WEBP 生效） | `number` | `0` | — | `public` | 否 |
| `image_blur_radius` | 高斯模糊半径（1~50） | `number` | `0` | — | `public` | 否 |
| `image_blur_sigma` | 高斯模糊标准差（1~50） | `number` | `0` | — | `public` | 否 |
| `image_sharpen` | 锐化强度（10~300） | `number` | `0` | — | `public` | 否 |
| `post_thumbnail_size` | 文章缩略图显示尺寸（宽x高，格式 `WxH`） | `string` | `800x800` | — | `public` | 否 |
| `page_thumbnail_size` | 页面缩略图显示尺寸（宽x高，格式 `WxH`） | `string` | `800x800` | — | `public` | 否 |
| `category_thumbnail_size` | 分类缩略图显示尺寸（宽x高，格式 `WxH`） | `string` | `300x300` | — | `public` | 否 |
| `tag_thumbnail_size` | 标签缩略图显示尺寸（宽x高，格式 `WxH`） | `string` | `300x300` | — | `public` | 否 |

---

## 6. 安全机制

| 域 | 当前实现 |
|---|---|
| 敏感数据 | secret 加密落 `cbos.system_config.config_value`；DTO 与 management get 恒回 `'******'`；请求日志不记录配置值或密钥；历史表 `secret` 项保存密文 |
| 租户隔离 | PG RPC 强制 `p_tenant_id` 过滤且表启用 FORCE RLS；`system_config` 唯一键 `(tenant_id, config_key)`；`config_update`/`config_toggle`/`config_delete` 以 `version` 条件 CAS；`seedOptions` 按租户独立写入 |
| 输入校验 | `validateOptionKey` 校验长度与格式；`createSchema` 校验 `group` 格式与 `valueType` 枚举；`validateOptionValue` 校验非空、64KB 上限与数值/单选/多选候选值；`batchSchema` 校验 1–100 且无重复 |
| 公开面收敛 | 动态配置不接受 `scope` 且默认内部；`/public/*` 按 `cbos.public_option` 运行时白名单 + 非加密且启用双重过滤，授权/撤销经 `/admin/public-keys` 或创建时 `isPublic` 完成，阻断匿名扩面与密文泄露 |
| 并发控制 | `version` 乐观锁 CAS，冲突返回 409 `CONFLICT` 且不改动数据 |
| 系统项保护 | `removeOption` 拒绝 `isSystem` 项 |
| 鉴权边界 | 管理面支持管理密钥 Bearer 或 CloudBase Auth Bearer 身份 + `config:manage` 权限码；内部面为 Bearer + CIDR；公开面无鉴权仅限流与白名单过滤；前端管理页经 Bearer 身份鉴权且不持有管理密钥 |
| 日志与异常 | `shouldAwaitCompletion: true`，`console.info` 结构化单行日志；写历史随 RPC 事务提交，日志失败不阻断响应；系统异常上抛并归一，不静默吞 |

当前功能限制：`preset.cacheTtlMs` / `OptionPreset.noCache` 已定义但当前未参与运行时缓存 TTL 计算；`OPTION_LIMITS.batchEntriesMax` 已声明但无批量写端点使用它。

---

## 7. 配置

`cloudfunctions/options/lib/config.ts` 与 `function.config.ts` 为环境变量唯一来源；`function.config.ts` 决定构建期注入云端产物的变量。

| 配置 | 归属 | 默认值 | 说明 |
|---|---|---|---|
| `CLOUDBASE_ENV_ID` | 必填 `envKeys` | 无 | 环境 ID；缺失 fail-fast |
| `OPTIONS_ENCRYPTION_KEY` | 必填 `envKeys` | 无 | 32 字节 base64 主密钥；缺失时写 secret 失败 |
| `OPTIONS_ADMIN_KEY` | 必填 `envKeys` | 无 | 管理 Bearer 密钥，长度 ≥ 32；常量时间比较 |
| `CLOUDBASE_REGION` | 可选 `optionalEnvKeys` | 无 | 云函数地域 |
| `CLOUDBASE_APIKEY` | 可选 `optionalEnvKeys` | 无 | 服务端 API Key，供 RPC 访问 PostgreSQL（`config_*` RPC） |
| `OPTIONS_ENCRYPTION_KEY_NEXT` | 可选 `optionalEnvKeys` | 无 | 加密主密钥轮换下一槽 |
| `OPTIONS_ADMIN_KEY_NEXT` | 可选 `optionalEnvKeys` | 无 | 管理密钥轮换下一槽 |
| `OPTIONS_ALLOWED_CIDRS` | 可选 `optionalEnvKeys` | 空（不限制） | 逗号分隔 CIDR 白名单；有规则且来源 IP 缺失时拒绝 |

前端常量 `OPTIONS_TENANT_ID = 'default'` 由 `apps/src/utils/constants.ts` 定义，`options.service.ts` 将其注入所有请求体。

---

## 8. 用法与运维

### 8.1 前端调用

- `fetchPublicOptions(keys)`：批量读取公开白名单配置，`useSiteMeta` 以 `['options','public',sortedKeys]` 为 queryKey 读取站点元信息与 `default_lang`，`APP_INFO` 与 `DEFAULT_LANG` 仅作兜底。
- `optionsAdminService`：提供 `listGrouped`、`create(CreateOptionInput)`、`update`、`remove`、`toggle`、`history`、`rollback`、`exportAll`、`importItems`、`testConnection`、`listPublicKeys`、`setPublicKey`，均经 CloudBase Auth Bearer 身份调用；`useOptionsQuery` 以 `['options','admin','list']` 为 queryKey，`useOptionsMutations` 写操作成功后按 `['options']` 失效列表缓存。
- 管理页新增配置项：`buildOptionCatalog(menuGroups, moduleOptions, existingKeys)` 合并 `SYSTEM_OPTION_DEFINITIONS` 与模块 `module.ts` 的 `options`，逐项过滤已创建键，按分类与配置项二级下拉选择；选择后按 `defaultValue` 预填，依 `valueType` 渲染 text（单行文本）、number、单选、多选、textarea、加密类型控件，经 `validateFormValue` 校验后调用 `create`（可按需勾选「公开读取」，secret 类型不可公开）。分类下无可添加项时不显示该分类，全部已建时创建按钮提交被禁用。页头「公开配置」弹窗复用 `usePublicOptionKeys` 管理 `cbos.public_option` 运行时白名单的授权与撤销。
- 编辑 secret 时前端将表单值置空提交，后端保持原密文不变。

#### 8.1.1 自定义配置参数与公开配置方法

`module.ts` 的 `options` 声明字段：`key`（`^[a-z][a-z0-9_]*$`，1–128，全项目唯一）、`group`、`desc`、`valueType`（六种类型之一）、`defaultValue?`、`candidates?`（`select`/`multi_select` 必填）。

| 方法 | 路径 | 鉴权 | 请求字段 | 响应 `result` |
| --- | --- | --- | --- | --- |
| POST | `/options/admin/create` | `config:manage` | `key, value, group?, valueType?, defaultValue?, candidates?, desc?, encrypt?, isPublic?` | `{option}`；`isPublic: true` 且非加密时同时加入公开白名单 |
| POST | `/options/admin/public-keys` | `config:manage` | `action: 'list' \| 'grant' \| 'revoke'`，`grant/revoke` 需 `key` | `{keys: string[]}` 或 `{key, action}` |
| POST | `/options/admin/get` | `config:manage` | `{key}` | `{key, value}`，secret 仅回 `******` |
| POST | `/options/admin/update` | `config:manage` | `{key, value?, version}` | `{option}`，CAS 冲突 409 `CONFLICT` |
| POST | `/options/admin/toggle` | `config:manage` | `{key, version}` | `{option}` |
| POST | `/options/admin/delete` | `config:manage` | `{key}` | `{key}` |
| POST | `/options/admin/history` | `config:manage` | `{key?, limit?, offset?}` | `{total, list}` |
| POST | `/options/admin/rollback` | `config:manage` | `{historyId}` | `{option, changed}` |
| POST | `/options/admin/export` | `config:manage` | 空对象 | `{items}` |
| POST | `/options/admin/import` | `config:manage` | `{items[]}` | `{created, updated, unchanged}` |
| POST | `/options/public/batch` | 公开只读 | `{keys: string[]}`（1–100 无重复） | `{values}` |
| POST | `/options/public/catalog` | 公开只读 | `{group?}` | `{items: PublicOptionCatalogItem[]}` |
| POST | `/options/public/schema` | 公开只读 | `{keys?: string[]}` | `{items: PublicOptionSchemaItem[]}` |

公开范围仅由 `cbos.public_option` 白名单决定，且只放行 `status=1`、`is_encrypted=false` 的键；非白名单键静默忽略。创建、授权与撤销均无需修改 `PUBLIC_OPTION_KEYS` 或重新部署 `options` 云函数。

### 8.2 播种、动态配置与密钥轮换

- `seedOptions(store, tenantId)` 仅写入 `CONFIG_PRESETS`（由 `SYSTEM_OPTION_DEFINITIONS` 生成）中带 `defaultValue` 且 `encrypt=false` 的 29 项，经 `config_create` 写入 `cbos.system_config`（`status=1`、`isSystem=true`、版本 1，并记历史 `operator=seed`）；已存在键跳过不覆盖，可重复执行。
- 后续新增配置项在管理页按分类与配置项二级下拉选择，或直接调用 `POST /options/admin/create`，按 `key` + `value` 创建并按需声明 `group` / `valueType` / `defaultValue` / `candidates` / `encrypt` / `desc` / `isPublic`；随后可用 `admin/get`、`admin/update`、`admin/delete`、`admin/toggle` 读写与启停，无需改动预设代码。动态配置默认仅内部可见，可在创建时传 `isPublic: true`，或经 `/options` 管理页「公开配置」弹窗 / `POST /options/admin/public-keys` 授权与撤销公开，无需修改 `PUBLIC_OPTION_KEYS` 或重新部署 `options` 云函数。
- `pnpm run cloudbase:init` 在 `cbf deploy` 完成后以 `OPTIONS_ADMIN_KEY` Bearer 调用 `POST /options/internal/seed`（写入 PG `cbos.system_config`），请求超时 30 秒，播种失败时初始化流程返回非零退出码；模块 `module.ts` 的 `options` 仅作为管理页可添加项目录，不参与初始化播种。
- 密钥轮换：同时配置 `OPTIONS_ENCRYPTION_KEY` 与 `OPTIONS_ENCRYPTION_KEY_NEXT`，新写入用主槽、解密按顺序尝试双槽；管理密钥轮换同理使用 `OPTIONS_ADMIN_KEY` / `_NEXT`。

### 8.3 角色与权限

浏览器管理页经 CloudBase Auth Bearer 身份与 `config:manage` 权限码鉴权；权限由 `packages/contracts/permission.ts` 的 `ROLE_PERMISSION_MATRIX` 按 `tenant_users.role_code` 映射，身份变更（禁用/改角色）由 `tenant_auth_resolve` 实时生效，无需清缓存。

### 8.4 图片设置（云存储图片基础处理）

`image_settings`（图片设置）分组的 15 项预设对应 CloudBase 云存储「图片基础处理」的 `imageMogr2` URL 参数，默认全部关闭（缩放与裁剪模式 `off`、旋转/质量/模糊/锐化数值 `0`、格式 `src`），在 `/options` 管理页改值后按缓存周期（30s TTL，写后立即失效）生效，不修改原图。

- 生效位置：`apps/src/pages/Uploads/FilesPage.tsx` 与 `packages/components/MediaPickerDialog.tsx` 的图片浏览，经 `@apps/hooks` 的 `useImageProcess` 读取公开配置并在 `item.url` 后追加 `&imageMogr2/...`（已有 `?` 用 `&`，否则 `?`），仅对 `image/*` 生效。
- 参数构建：`apps/src/utils/image-process.ts` 按「缩放 → 裁剪 → 旋转 → 格式 → 质量 → 模糊 → 锐化」固定顺序拼接，数值须为严格十进制整数且位于官方范围，枚举限定白名单；非法值忽略对应操作，禁止拼接配置原文（防 `|saveas`、水印等指令注入）。
- 官方范围与计费：缩放宽高 1~10000、百分比 1~1000；裁剪宽高 1~10000、偏移 0~9999；旋转 0~360；质量 1~100（仅 JPG/WEBP）；模糊半径与标准差各 1~50 且须同时有效；锐化 10~300。图片基础处理默认开启，由数据万象按量计费，处理结果由 CDN 缓存。

示例：在 `/options` 管理页将 `image_thumbnail_mode=scale`、`image_thumbnail_width=50`、`image_format=webp`、`image_quality=80` 保存后，媒体库图片链接变为 `...?sign=xxx&t=yyy&imageMogr2/thumbnail/!50p/format/webp/quality/80`。

#### 8.4.1 缩略图显示尺寸

`image_settings` 分组另含 4 项公开字符串配置，值为 `WxH`（默认 `post_thumbnail_size` / `page_thumbnail_size` 为 `800x800`，`category_thumbnail_size` / `tag_thumbnail_size` 为 `300x300`），用于缩略图的显示尺寸：

- 解析：`apps/src/utils/thumbnail-size.ts` 的 `parseThumbnailSize` 与 `resolveThumbnailSizes` 严格匹配 `宽x高`（1~10000 的十进制整数），缺失或非法值回退对应场景默认尺寸。
- 读取：`apps/src/hooks/useThumbnailSizes.ts` 经 `fetchPublicOptions` 批量读取 4 个公开键，按 `post` / `page` / `category` / `tag` 返回解析结果（缓存 60 秒）。
- 消费：`@apps/blocks/CoverImageField` 按 `size` 设置宽高比与最大宽度（文档设置面板按 `postType` 取文章或页面尺寸，分类/标签编辑弹窗按分类法取分类或标签尺寸）；`ContentTable` 缩略图列按宽高比等比展示。

### 8.5 验证

当前验证结果：`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm build` 全部通过；`__tests__/options.test.ts` 覆盖初始化预设、动态键名与值校验、动态配置 CRUD、租户隔离、CAS、加密脱敏、播种幂等与公开白名单过滤；`__tests__/image-process.test.ts` 覆盖七类图片处理参数、组合顺序、URL 拼接与注入防护；`__tests__/thumbnail-size.test.ts` 覆盖 WxH 解析、越界与格式非法回退及按场景聚合解析。

---

## 9. 代码索引

```text
cloudfunctions/options/
├─ index.ts                  入口：defineFunction + V4 包络 + Retry-After + onCompleted
├─ function.config.ts        必填 envKeys 与可选 optionalEnvKeys 注入清单
├─ middleware/
│  ├─ context.ts             OptionsScope（tenantId / authMode / keyId / sessionUid / retryAfterSeconds）
│  └─ guards.ts              CIDR / JSON / IP 限流 / 管理密钥或 Bearer 鉴权 / 身份限流 / 租户解析
├─ routes/
│  ├─ index.ts               三面路由拼接
│  ├─ shared.ts              守卫组合与错误映射
│  ├─ admin.ts / public.ts / internal.ts   9 条端点
│  └─ fields.ts              zod 入参 schema 与 parseBody
└─ lib/
   ├─ constants.ts / types.ts / presets.ts / messages.ts   限额、公开白名单、契约、29 项初始化预设、文案
   ├─ config.ts / validation.ts / response.ts              环境变量、纯校验、V4 包络与错误归一
   ├─ secret.service.ts / store.ts / options.service.ts    AES-256-GCM、PG config_* RPC 适配与 CAS、缓存与业务服务
   ├─ seed.ts / telemetry.service.ts                      默认播种、完成钩子
   └─ route-path.ts                                      路径前缀补齐与回填
```

| 路径 | 职责 |
|---|---|
| `apps/src/services/options.service.ts` | `fetchPublicOptions` + `optionsAdminService` |
| `apps/src/hooks/useSiteMeta.ts` | 公开站点元信息与默认语言读取，常量兜底 |
| `apps/src/pages/Options/hook/useOptionsQuery.ts` | 管理端分组列表读取与行展平 |
| `apps/src/pages/Options/optionCatalog.ts` | 可添加配置项目录构建与表单值校验 |
| `apps/src/pages/Options/hook/useOptionsMutations.ts` | 目录选择、增删改启停、弹窗状态与操作回调 |
| `apps/src/pages/Options/hook/useOptions.ts` | 查询与写操作组合器 |
| `apps/src/pages/Options/` | `OptionsPage.tsx` 与 `layout/OptionEditorDialog.tsx`（二级下拉与六类控件，路由表登记并声明 `OPTIONS_READ`） |
| `packages/contracts/options-catalog.ts` | 前后端共享的 `OptionDefinition`、`SYSTEM_OPTION_DEFINITIONS`、`IMAGE_PROCESS_OPTION_KEYS`、`THUMBNAIL_SIZE_OPTION_KEYS` 与六类值类型 |
| `apps/src/utils/image-process.ts` | `imageMogr2` 参数构建与图片 URL 追加纯函数 |
| `apps/src/hooks/useImageProcess.ts` | 公开图片处理配置读取与浏览链接转换 Hook |
| `apps/src/utils/thumbnail-size.ts` | `WxH` 缩略图尺寸解析与默认尺寸回退纯函数 |
| `apps/src/hooks/useThumbnailSizes.ts` | 公开缩略图尺寸配置读取与场景尺寸解析 Hook |
| `apps/src/blocks/CoverImageField.tsx` | 缩略图选择与预览公共组件（按传入尺寸等比显示） |
| `apps/src/pages/Uploads/FilesPage.tsx`、`packages/components/MediaPickerDialog.tsx` | 媒体库与图片选择器的图片浏览应用点 |
| `__tests__/{options,options.service,options-rpc-store,guards,use-site-meta,image-process,thumbnail-size}.test.ts` | 预设/校验/加密/租户隔离/CAS/播种/公开过滤/RPC 适配/守卫负向/图片处理参数/缩略图尺寸解析测试 |
