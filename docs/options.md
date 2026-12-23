# 系统配置规范（Options）

| 元数据 | 值 |
|---|---|
| 状态 | 已实施 |
| 版本 | 1.1.0 |
| 日期 | 2026-12-23 |
| 范围 | `cloudfunctions/options/`、`apps/src/services/options.service.ts`、`apps/src/hooks/useOptionsAdmin.ts`、`apps/src/hooks/usePublicOptions.ts`、`extensions/modules/options/`、`packages/fn/session-auth.ts` |

本文档描述当前代码的功能、结构与用法。

---

## 1. 概述

### 1.1 功能与边界

系统配置中心提供「预设驱动、分组展示、服务端权威校验、敏感值加密、可审计、可缓存、租户隔离」的配置管理能力。

`cloudfunctions/options/lib/presets.ts` 定义 54 项预设，覆盖 8 个业务分组（`general`、`wechat`、`payment`、`notification`、`agent`、`cloudbase`、`cloudrun`、`password_policy`），`GROUP_LABELS` 另含 `storage` 分组标签。

功能边界：

- 基础设施密钥（CloudBase SecretId/SecretKey、数据库凭证）由服务端环境变量提供，不进入配置集合；业务密钥加密后存入集合。
- 不做租户任意代码执行、配置热更新推送、跨实例共享缓存、配置审批工作流与存量数据迁移。

### 1.2 术语

| 术语 | 含义 |
|---|---|
| 预设（preset） | `CONFIG_PRESETS` 中的合法配置键定义，含分组、值类型、默认值、候选值、加密标记与读取作用域 |
| 作用域（scope） | `public`（登录前按白名单读取）、`internal`（仅服务端内部读取）、`secret`（管理端脱敏展示、服务端解密使用） |
| 租户主键 | `${tenantId}::${key}`，保证 `(tenantId, key)` 唯一并强制隔离 |
| CAS | 更新/启停时按 `tenantId`、`_id`、`version` 精确匹配，冲突返回 409 `CONFLICT` |
| V4 包络 | 统一响应 `{code?, message?, result?, requestId}`，成功含 `result`，失败含 `code`/`message` |

---

## 2. 架构

### 2.1 分层组件

```mermaid
flowchart TB
    subgraph Client["前端"]
        PAGE["extensions/modules/options/pages/index.tsx<br/>index.page.ts（permission: OPTIONS_READ）"]
        HOOK["hooks/useOptionsAdmin.ts + usePublicOptions.ts"]
        SVC["services/options.service.ts<br/>fetchPublicOptions + optionsAdminService"]
    end
    subgraph Gateway["CloudBase 网关 /api/options/*"]
        OPT["cloudfunctions/options/：routes/{admin,public,internal}.ts<br/>middleware/guards.ts + lib/*"]
    end
    subgraph Data["数据层"]
        DOC[("文档库：cb_options / cb_options_audit_logs")]
        AUTH[("auth 云函数 + cms.users/roles/permissions<br/>会话 + CSRF + 权限码 RPC")]
    end
    PAGE --> HOOK --> SVC --> OPT
    OPT --> DOC
    OPT --> AUTH
    OPT -->|"session-auth.ts：sid + CSRF + 权限码"| AUTH
```

### 2.2 依赖方向与鉴权通道

- 预设只声明「有哪些配置、怎么校验」；后端是校验与解密的唯一权威；前端只做展示与交互，不持有管理密钥、不解密 secret。
- 依赖方向：`预设 → 存储/服务 → 云函数路由 → 前端 service → hooks → 页面`；消费方平行于页面依赖 service。
- 管理面鉴权双通道：服务端调用使用 `OPTIONS_ADMIN_KEY` / `_NEXT` Bearer；浏览器会话使用 `auth` 云函数签发的 `wbo_sid` + `X-CSRF-Token` + 权限码（`options:read` / `options:update`）。前端管理页使用会话通道。

---

## 3. 核心流程

### 3.1 写链路

```mermaid
sequenceDiagram
    participant P as 管理页 useOptionsAdmin
    participant A as POST /options/admin/*
    participant G as 守卫链
    participant S as options.service
    participant D as cb_options
    P->>A: POST + tenantId + CSRF + wbo_sid Cookie
    A->>G: CIDR → JSON → IP 限流 → 管理/会话鉴权 → 身份限流 → 租户解析
    G-->>A: OptionsScope（tenantId / authMode / sessionUid / keyId）
    A->>S: zod 校验 → 预设键名/值校验
    S->>D: insertDoc / updateWhere(version CAS) / removeDoc
    S->>S: docCache.invalidate(tenantId::key)
    A-->>P: V4 成功 {requestId, result: {option}}
    A->>A: onCompleted（info 级日志 + 写审计）
```

守卫顺序由 `routes/shared.ts` 的 `adminGuards` 与 `routes/admin.ts` 的 `guards` 组合：`createCidrGuard()` → `createJsonGuard()` → `createRateGuard('public')`（IP 限流前置）→ `createAdminGuard(permission)` → `createRateGuard('admin')` → `createTenantGuard('body')`。

写操作规则：

- `admin.create` 的键必须命中预设，写入的 `doc.isSystem` 恒为 `false`；重复键返回 409 `CONFLICT`。
- 编辑 `secret` 时 `value` 留空保持原密文不变，非空才重新加密。
- `seedOptions` 写入带默认值项时置 `isSystem: true`；删除系统内置项返回 403 `SYSTEM_IMMUTABLE`。
- 更新与启停均带 `version` CAS，冲突返回 409 `CONFLICT`。

### 3.2 读链路

| 链路 | 端点 | 鉴权与过滤 | 数据形态 |
|---|---|---|---|
| 管理端分组列表 | `POST /options/admin/list` | `options:read` + 固定单租户 | 查 `status=1`，按 `group` 聚合为 `OptionGroupMap`，`secret` 值置 `'******'` |
| 管理端单条读取 | `POST /options/admin/get` | `options:read` + 固定单租户 | 预设键名校验后读取；加密项只回固定掩码 `'******'`，不存在返回 404 |
| 公开批量读取 | `POST /options/public/batch` | 无鉴权，仅 IP 限流 + 固定单租户 | 仅放行 `scope=public && !encrypt` 的 8 个白名单键，非白名单与 secret 静默忽略，缺失键回 `null` |
| 服务端内部读取 | `POST /options/internal/get` | 内部 Bearer + CIDR + 固定单租户 | `resolveValue` 解密后返回明文，仅服务端内部流转 |

> 租户由服务端固定为 `FIXED_TENANT_ID`（`packages/contracts/tenant.ts`），请求体/查询串中的 `tenantId` 被忽略，防止跨租户访问。

### 3.3 缓存与并发控制

- 缓存使用 `createTtlCache<OptionDoc | null>`，默认 TTL 30s、上限 500 条，键为 `${tenantId}::${key}`；`null` 表示「记录不存在」也缓存；`preset.noCache: true` 直接回源；写操作后 `docCache.invalidate` 对应键。
- 批量读通过 `batchGetDocs` 以 `$in` 一次查询多个 `_id`。
- 多实例缓存各自独立，写后失效仅作用于当前实例，其他实例靠 TTL 过期。
- `preset.cacheTtlMs` 字段已定义但当前未参与缓存 TTL 计算，统一使用 `defaultCacheTtlMs`。

### 3.4 审计与请求日志

```mermaid
flowchart LR
    R["响应就绪"] --> C["onCompleted（shouldAwaitCompletion: true）"]
    C --> L["console.info 结构化单行日志<br/>requestId/action/method/path/status/ok/durationMs/tenantId/authMode"]
    C --> W{"WRITE_ACTIONS？"}
    W -->|是| A["runSideEffectSafely → writeAudit<br/>cb_options_audit_logs，_id=audit_requestId，expireAt=at+30d"]
    W -->|否| E["结束"]
```

- `WRITE_ACTIONS` 为 `admin.options.create`、`admin.options.update`、`admin.options.delete`、`admin.options.toggleStatus`。
- 审计只记录 `requestId`、`tenantId`、`action`、`key`、`status`、`clientIp`、`createdAt`、`expireAt`，不记录配置值或密钥；审计失败由 `runSideEffectSafely` 降级，不阻断业务。
- 429 等可重试错误由 `OptionsRequestError(..., retryable, retryAfterSeconds)` 回填 `scope.retryAfterSeconds`，入口输出 `Retry-After` 响应头。

---

## 4. 接口

### 4.1 通用约定

- 成功 `{requestId, result}`（不含 `code`）；失败 `{requestId, code, message}`（不含 `result`）；前端 `unwrapApiResponse` 以 `result` 键存在与否判定成败，失败抛 `ApiBizError(code, message)`。
- 全部端点为 `POST` + `application/json`，请求体必须含 `tenantId`（前端固定 `OPTIONS_TENANT_ID = 'default'`）；`parseBody` 以 zod schema 校验，首个非法字段归一为 400 `PARAMS_INVALID`。
- 响应头由 `DEFAULT_SECURITY_HEADERS` 统一输出（CSP、HSTS、X-Content-Type-Options、X-Frame-Options、Referrer-Policy、Cache-Control: no-store）。

### 4.2 OpenAPI 3.1

```yaml
openapi: 3.1.0
info:
  title: CloudBase One Options API
  version: 1.1.0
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
        - sessionCookie: []
        - csrfHeader: []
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
        - sessionCookie: []
        - csrfHeader: []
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
      summary: 新增配置（键必须命中预设，secret 加密落库）
      operationId: adminCreate
      security:
        - adminBearer: []
        - sessionCookie: []
        - csrfHeader: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [tenantId, key, value]
              properties:
                tenantId: { type: string, minLength: 1 }
                key: { type: string, minLength: 1 }
                value: { type: string, minLength: 1 }
                desc: { type: string }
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
        - sessionCookie: []
        - csrfHeader: []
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
        - sessionCookie: []
        - csrfHeader: []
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
        - sessionCookie: []
        - csrfHeader: []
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
components:
  securitySchemes:
    adminBearer: { type: http, scheme: bearer, description: "OPTIONS_ADMIN_KEY / _NEXT，常量时间比较" }
    internalBearer: { type: http, scheme: bearer, description: "内部管理密钥，常量时间比较" }
    sessionCookie: { type: apiKey, in: cookie, name: wbo_sid }
    csrfHeader: { type: apiKey, in: header, name: X-CSRF-Token }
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
        valueType: { type: string, enum: [string, text, select, secret, number, boolean, json] }
        group: { type: string }
        desc: { type: [string, 'null'] }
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
| `BAD_REQUEST` / `PARAMS_INVALID` | 400 | 请求体非 JSON 对象或 zod schema 校验失败（含批量键重复） |
| `AUTH_MISSING` / `AUTH_INVALID` | 401 | 缺少管理凭据、Bearer 无效、会话失效或 CSRF 失败 |
| `AUTH_FORBIDDEN` | 403 | CIDR 不在白名单、权限码不足 |
| `SYSTEM_IMMUTABLE` | 403 | 删除系统内置（`isSystem: true`）配置项 |
| `NOT_FOUND` | 404 | 路由未命中或配置项不存在 |
| `METHOD_NOT_ALLOWED` | 405 | 路径命中但方法不允许 |
| `PAYLOAD_TOO_LARGE` | 413 | 请求体超过运行时上限 |
| `CONTENT_TYPE_INVALID` | 415 | 写请求未使用 `application/json` |
| `CONFLICT` | 409 | `KEY_DUPLICATE` 或 `VERSION_CONFLICT` 映射 |
| `RATE_LIMITED` | 429 | 限流超限，附 `Retry-After` 头 |
| `INTERNAL_ERROR` | 500 | 未处理异常或 `ENCRYPT_KEY_MISSING`；只回固定文案，不回显数据库错误 |

---

## 5. 数据模型

### 5.1 预设与类型定义

`cloudfunctions/options/lib/types.ts` 定义的数据结构：

```ts
type OptionValueType = 'string' | 'text' | 'select' | 'secret' | 'number' | 'boolean' | 'json'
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
    group: string; desc: string | null; status: number
    isEncrypted: boolean; isSystem: boolean; version: number
    tenantId: string; createdAt: number; updatedAt: number
}

interface OptionDto {
    key: string; value: string; valueType: OptionValueType
    group: string; desc: string | null; status: number
    isEncrypted: boolean; version: number
}
type OptionGroupMap = Record<string, OptionDto[]>
```

`cloudfunctions/options/lib/validation.ts` 的校验规则：键名长度 1–128、正则 `^[a-z][a-z0-9_]*$` 且必须命中 `PRESET_BY_KEY`；值非空且 UTF-8 字节数 ≤ 64KB；`select` 须属于 `candidates`；`number` 须为有限数值；`boolean` 仅 `true`/`false`；批量键 1–100 且无重复。

### 5.2 集合与主键

| 集合 | 主键 | 用途 | 保留策略 |
|---|---|---|---|
| `cb_options` | `${tenantId}::${key}` | 配置文档，租户与键唯一 | 常驻 |
| `cb_options_audit_logs` | `audit_${requestId}` | 写操作审计；重复 `requestId` 不覆盖 | `expireAt = at + 30 天` |

缓存键与配置主键一致，同为 `${tenantId}::${key}`。

### 5.3 加密与脱敏

- AES-256-GCM，使用 `cloudfunctionone/device-auth/crypto` 的 `encryptSecret` / `decryptSecret`，密文格式 `v1:iv:tag:data`。
- `OPTIONS_ENCRYPTION_KEY` 为必填主密钥，`OPTIONS_ENCRYPTION_KEY_NEXT` 为轮换下一槽；解密按顺序尝试双槽，全部失败视为密文损坏；密钥缺失时写 secret 抛 `ENCRYPT_KEY_MISSING` → 500 固定文案，不降级明文。
- `toDto` 对 `isEncrypted` 项返回 `maskSecret() = '******'`，明文不出网。

### 5.4 公开白名单

`PUBLIC_OPTION_KEYS` 共 8 个：`site_appname`、`site_author`、`site_email`、`site_description`、`site_keywords`、`page_size`、`cloudbase_env_id`、`retention_policy`。`batchPublicValues` 另按 `preset.scope === 'public' && !preset.encrypt` 二次过滤，非白名单静默忽略。

---

## 6. 安全机制

| 域 | 当前实现 |
|---|---|
| 敏感数据 | secret 加密落 `cb_options`；DTO 恒回 `'******'`；审计与请求日志不记录配置值或密钥 |
| 租户隔离 | `queryDocs` 强制注入 `tenantId`；主键 `tenantId::key`；`updateWhere` 条件含 `tenantId`、`_id`、`version`；`seedOptions` 按租户独立写入 |
| 输入校验 | `validateOptionKey` 校验长度、正则与预设成员；`validateOptionValue` 校验候选值、数值、布尔与 64KB 上限；`batchSchema` 校验 1–100 且无重复 |
| 并发控制 | `version` 乐观锁 CAS，冲突返回 409 `CONFLICT` 且不改动数据 |
| 系统项保护 | `removeOption` 拒绝 `isSystem` 项 |
| 鉴权边界 | 管理面支持 Bearer 或 `wbo_sid` + CSRF + 权限码；内部面为 Bearer + CIDR；公开面无鉴权仅限流与白名单过滤；前端管理页经会话鉴权且不持有管理密钥 |
| 日志与异常 | `shouldAwaitCompletion: true`，`console.info` 结构化单行日志；审计失败由 `runSideEffectSafely` 降级不阻断业务；系统异常上抛并归一，不静默吞 |

当前功能限制：`preset.cacheTtlMs` 未接入分 TTL 缓存逻辑；`OPTION_LIMITS.batchEntriesMax` 已声明但无批量写端点使用它。

---

## 7. 配置

`cloudfunctions/options/lib/config.ts` 与 `function.config.ts` 为环境变量唯一来源；`function.config.ts` 决定构建期注入云端产物的变量。

| 配置 | 归属 | 默认值 | 说明 |
|---|---|---|---|
| `CLOUDBASE_ENV_ID` | 必填 `envKeys` | 无 | 环境 ID；缺失 fail-fast |
| `OPTIONS_ENCRYPTION_KEY` | 必填 `envKeys` | 无 | 32 字节 base64 主密钥；缺失时写 secret 失败 |
| `OPTIONS_ADMIN_KEY` | 必填 `envKeys` | 无 | 管理 Bearer 密钥，长度 ≥ 32；常量时间比较 |
| `CLOUDBASE_REGION` | 可选 `optionalEnvKeys` | 无 | 云函数地域 |
| `CLOUDBASE_APIKEY` | 可选 `optionalEnvKeys` | 无 | 服务端 API Key，供 `app.database()` 访问文档库 |
| `CSRF_TOKEN_SECRET` | 可选 `optionalEnvKeys` | 无 | 会话鉴权用 CSRF 密钥，必须与 `auth` 云函数同值 |
| `OPTIONS_ENCRYPTION_KEY_NEXT` | 可选 `optionalEnvKeys` | 无 | 加密主密钥轮换下一槽 |
| `OPTIONS_ADMIN_KEY_NEXT` | 可选 `optionalEnvKeys` | 无 | 管理密钥轮换下一槽 |
| `OPTIONS_ALLOWED_CIDRS` | 可选 `optionalEnvKeys` | 空（不限制） | 逗号分隔 CIDR 白名单；有规则且来源 IP 缺失时拒绝 |

前端常量 `OPTIONS_TENANT_ID = 'default'` 由 `apps/src/utils/constants.ts` 定义，`options.service.ts` 将其注入所有请求体。

---

## 8. 用法与运维

### 8.1 前端调用

- `fetchPublicOptions(keys)`：批量读取公开白名单配置，`usePublicOptions` 以 `['options','public',sortedKeys]` 为 queryKey，`keys` 为空时不发起请求。
- `optionsAdminService`：提供 `listGrouped`、`get`、`create`、`update`、`remove`、`toggle` 六个方法，均经会话 Cookie + CSRF 调用；`useOptionsAdmin` 以 `['options','admin','list']` 为 queryKey，写操作成功后失效列表缓存。
- 编辑 secret 时前端将表单值置空提交，后端保持原密文不变。

### 8.2 播种与密钥轮换

- `seedOptions(store, tenantId)` 仅写入 `CONFIG_PRESETS` 中带 `defaultValue` 且 `encrypt=false` 的项，置 `isSystem: true`；已存在键跳过不覆盖，可重复执行。
- 密钥轮换：同时配置 `OPTIONS_ENCRYPTION_KEY` 与 `OPTIONS_ENCRYPTION_KEY_NEXT`，新写入用主槽、解密按顺序尝试双槽；管理密钥轮换同理使用 `OPTIONS_ADMIN_KEY` / `_NEXT`。

### 8.3 角色与权限

浏览器管理页经 `wbo_sid` + `X-CSRF-Token` + `options:read` / `options:update` 权限码鉴权。`cms.users.role_key` 设为 `admin` 时取权限字典全量，或在 `cms.roles.permissions` JSONB 配置对应权限码；变更后经 `auth_dir_user_record` / `auth_dir_role_permissions` RPC 实时生效，无需清缓存。

### 8.4 验证

当前验证结果：`pnpm typecheck`、`pnpm lint`、`pnpm test`（23 文件 248 项，其中 `__tests__/options.test.ts` 18 项、`__tests__/options.service.test.ts` 8 项、`__tests__/guards.test.ts` 10 项）、`cloudfunctionone` test（37 文件 553 项）、`pnpm build`、`pnpm cloudbase:build` 均通过。

---

## 9. 代码索引

```text
cloudfunctions/options/
├─ index.ts                  入口：defineFunction + V4 包络 + Retry-After + onCompleted
├─ function.config.ts        必填 envKeys 与可选 optionalEnvKeys 注入清单
├─ middleware/
│  ├─ context.ts             OptionsScope（tenantId / authMode / keyId / sessionUid / auditKey / retryAfterSeconds）
│  └─ guards.ts              CIDR / JSON / IP 限流 / 管理或会话鉴权 / 身份限流 / 租户解析
├─ routes/
│  ├─ index.ts               三面路由拼接
│  ├─ shared.ts              守卫组合与错误映射
│  ├─ admin.ts / public.ts / internal.ts   8 条端点
│  └─ fields.ts              zod 入参 schema 与 parseBody
└─ lib/
   ├─ constants.ts / types.ts / presets.ts / messages.ts   集合、限额、契约、54 项预设、文案
   ├─ config.ts / validation.ts / response.ts              环境变量、纯校验、V4 包络与错误归一
   ├─ secret.service.ts / store.ts / options.service.ts    AES-256-GCM、文档访问 CAS、缓存与业务服务
   ├─ seed.ts / audit.service.ts / telemetry.service.ts    默认播种、审计落库、完成钩子
   └─ session-auth.ts / route-path.ts                      共享会话鉴权与路径补齐
```

| 路径 | 职责 |
|---|---|
| `apps/src/services/options.service.ts` | `fetchPublicOptions` + `optionsAdminService`（6 方法） |
| `apps/src/hooks/useOptionsAdmin.ts` | 管理端分组列表与增删改启停 |
| `apps/src/hooks/usePublicOptions.ts` | 公开白名单批量读取 |
| `extensions/modules/options/` | `module.ts` + `pages/index.tsx`（管理页）+ `index.page.ts`（`permission: OPTIONS_READ`） |
| `packages/fn/session-auth.ts` | content/options 共用的 `wbo_sid` + CSRF + 权限码校验 |
| `__tests__/{options,options.service,guards,session-auth}.test.ts` | 预设/校验/加密/租户隔离/CAS/播种/公开过滤/守卫负向测试 |
