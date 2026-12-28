# 自定义 API 与扩展文档（Custom API & Extension Reference）

| 元数据 | 值 |
| --- | --- |
| 状态 | 基座代码已实施并通过质量门禁；迁移 `0141`、`0146`–`0149` 与云函数分批部署待执行（业务仓需先处理自有扩展迁移） |
| 版本 | 2.0.0 |
| 日期 | 2026-12-28 |
| 适用范围 | 基座 `auth`、`options`、`service`、`content`、`system` 五个 HTTP 云函数、`cbos` 数据库扩展表，以及业务项目 `cloudfunctions/`、`modules/` 的自定义模块接入 |
| 事实来源 | 以当前生效代码为准；开放端点清单以 `packages/contracts/public-api.ts` 的 `OPEN_API_SETTINGS` 为唯一事实来源 |
| 需求等级 | RFC 2119：必须（MUST）、禁止（MUST NOT）、应当（SHOULD）、可以（MAY） |

---

## 目录

- [1. 通用约定](#1-通用约定)
- [2. 调用流程](#2-调用流程)
- [3. 端点总览与自定义参数方法](#3-端点总览与自定义参数方法)
- [4. 开放模型与扩展机制](#4-开放模型与扩展机制)
- [5. 参数与权限设计要点](#5-参数与权限设计要点)
- [6. 业务规则与数据约束](#6-业务规则与数据约束)
- [7. 可扩展性评估与风险](#7-可扩展性评估与风险)
- [8. 成熟案例与开源实践对照](#8-成熟案例与开源实践对照)
- [9. OpenAPI 31-定义](#9-openapi-31-定义)
- [10. 实施路线、验收与待办](#10-实施路线验收与待办)
- [11. 代码索引与验证结果](#11-代码索引与验证结果)

---

## 1. 通用约定

### 1.1 基础地址与路径

网关按云函数前缀路由，`<envId>` 为 CloudBase 环境 ID：

```text
https://<envId>.service.tcloudbase.com/<function>/<route>
```

云函数入口经 `readHttpPath` / `withPath` 补回网关剥掉的前缀，因此网关路径与函数内路由路径一致。全部端点经 `Domain="*"` 路由接入，`UpstreamResourceType=WEB_SCF`、`UpstreamResourceVersion=$LATEST`、`EnablePathTransmission=true`。

### 1.2 响应包络

所有响应统一为 V4 四字段包络；成功时带 `result`，失败时仅含 `requestId`、`code`、`message`，禁止回显堆栈与数据库内部错误。

```json
{ "requestId": "97b48d9c", "result": { "items": [] } }
{ "requestId": "a8daea9b", "code": "PARAMS_INVALID", "message": "请求字段 slug 不合法" }
```

### 1.3 鉴权模式

| 模式 | 凭据 | 身份来源 | 适用端点 |
| --- | --- | --- | --- |
| `public` | 无 | 服务端回填 `DEFAULT_TENANT_ID=1` | 开放清单端点、`/options/public/batch` |
| `app` | `Authorization: Bearer <appToken>` | HMAC 验签 + `api_key_resolve` + `scopes` 校验 | `/content/client/comments` |
| `session` | `Authorization: Bearer <CloudBase 会话令牌>` | 网关 `/auth/v1/user/me` 核验 + `tenant_auth_resolve` + 权限码 | 管理端点 |
| `appKey` | 请求体 `appKey` + `appSecret` | `api_key_resolve` 校验 SHA-256 摘要 | `/auth/public/app-token` |
| `internal` | `x-site-internal-token` + 来源 CIDR | 服务间令牌常量时间比对 | `/content/sites/webhook/publish` |

会话权限码与角色矩阵定义于 `packages/contracts/permission.ts`：11 个权限码，`platform_admin` / `tenant_owner` 拥有全部权限，`support` 仅 `system:log`。`tenantId` 必须由服务端身份推导，请求体禁止传入。

### 1.4 限流档位

| 档位 | 阈值 | 计数维度 | 适用端点 |
| --- | --- | --- | --- |
| public | 60 次 / 60 秒 | `service` 按 IP；`content` / `options` 按 `uid ?? IP` | `/service/file/modules`、`/service/file/upload-policy`、`/content/client/comments` |
| public（通用） | 120 次 / 60 秒 | `uid ?? IP` | `/content/public/*`、`/options/public/*` |
| public（认证） | 120 次 / 60 秒 | 可信 IP | `auth` 全局（含 `/auth/public/permissions`、`/auth/admin/api-keys`） |
| public（系统） | 60 次 / 60 秒 | 可信 IP | `/system/public/health`、`/system/public/openapi` |
| token | 10 次 / 60 秒 | 可信 IP | `/auth/public/app-token` |
| read / write | 120 次 / 60 秒 | `uid ?? IP` | `service` 管理端点；上传端点按 IP 100 次 / 60 秒 |

`API_RATE_PRESETS` 定义于 `packages/contracts/api-settings.ts`，各函数守卫实现保持同档位口径。超频返回 `429 RATE_LIMITED`，`Retry-After` 由 `scope.retryAfterSeconds` 输出。

### 1.5 错误码

| HTTP | code | 含义与触发条件 |
| --- | --- | --- |
| 400 | `PARAMS_INVALID` | zod 校验失败、参数/策略格式非法、缺少 `slug`、加密项试图公开、内容类型未注册 |
| 400 | `CONTENT_BLOCKED` | 评论命中敏感词 `BLOCK` 级别 |
| 401 | `AUTH_MISSING` | 缺少会话或内部凭据 |
| 401 | `AUTH_INVALID` | 会话失效、应用令牌无效、应用凭证无效或已过期 |
| 401 | `UNAUTHORIZED` | 应用凭证校验失败（`/auth/public/app-token`） |
| 403 | `AUTH_FORBIDDEN` | 权限码不足、缺少 `comment:write` 范围、来源不在 CIDR 白名单 |
| 404 | `NOT_FOUND` | 站点 / 配置项 / 凭证不存在 |
| 405 | `METHOD_NOT_ALLOWED` | 路径存在但方法不允许 |
| 400 | `INVALID_MODULE` | 文件归属模块不存在或未启用 |
| 400 | `MEDIA_TYPE_UNSUPPORTED` | 文件类型不在全局或模块策略内 |
| 400 | `INVALID_SIZE` / `MEDIA_VERIFY_FAILED` | 文件大小超限或内容核验失败 |
| 409 | `CONFLICT` | 配置键、应用凭证重复、模块目录或配置版本冲突 |
| 409 | `FILE_REFERENCED` | 模块存在文件引用，禁止停用或删除 |
| 413 | `PAYLOAD_TOO_LARGE` | 配置值超过 64 KiB |
| 415 | `CONTENT_TYPE_INVALID` | 请求 `Content-Type` 非 JSON |
| 429 | `RATE_LIMITED` | 超过对应档位限流 |
| 500 | `INTERNAL_ERROR` | 未识别异常，固定文案 |
| 503 | `SERVICE_UNAVAILABLE` | 应用凭证 RPC 不可用 |
| 503 | `OPS_KEY_UNAVAILABLE` | 内部运维密钥未配置 |

---

## 2. 调用流程

```mermaid
sequenceDiagram
    autonumber
    participant C as 消费端 / 管理端
    participant G as CloudBase 网关
    participant F as 云函数守卫链
    participant R as PostgreSQL RPC

    C->>G: POST /<function>/<route> (JSON)
    G->>F: 补回路径前缀 + 转发请求
    F->>F: CIDR / JSON / 限流 / 鉴权 / 租户回填
    alt 鉴权失败或超频
        F-->>C: 4xx V4 错误包络
    else 校验通过
        F->>R: 参数化 RPC 调用（p_tenant_id 由服务端推导）
        R->>R: FORCE RLS + tenant_isolation
        R-->>F: 业务数据或 {ok, code, message}
        F-->>C: 200 V4 成功包络（或映射后的错误包络）
    end
```

应用凭证调用链：`POST /auth/public/app-token` 签发短期 HMAC 令牌（有效期 3600 秒）→ `POST /content/client/comments` 携带 `Bearer <appToken>` → `verifyAppToken` 验签 → `api_key_resolve` 校验状态与 `scopes` → 敏感词检查 → `client_comment_submit` 幂等写入。

---

## 3. 端点总览与自定义参数/方法

开放清单共 22 个端点（以 `OPEN_API_SETTINGS` 为唯一事实来源，完整路径见 `/system/public/openapi`）；另含应用凭证、消费端写入、文件模块/配置/凭证管理、站点 webhook 等非开放端点。下表列出自定义扩展直接相关的端点，参数与方法总表见 §3.1。

| 分类 | 方法 | 路径 | 鉴权 | 权限 / 范围 | 开放清单 |
| --- | --- | --- | --- | --- | --- |
| 文件目录 | POST | `/service/file/modules` | public | — | 是 |
| 文件目录 | POST | `/service/file/upload-policy` | public | — | 是 |
| 文件读取 | POST | `/service/file/signed-url` | public | — | 是 |
| 文件上传 | POST | `/service/file/upload-token` | session | `file:manage` | 否 |
| 文件上传 | POST | `/service/file/record` | session | `file:manage` | 否 |
| 文件管理 | POST | `/service/admin/file-module/list` | session | `file:manage` | 否 |
| 文件管理 | POST | `/service/admin/file-module/sync` | session | `file:manage` | 否 |
| 公开配置 | POST | `/options/public/catalog` | public | — | 是 |
| 公开配置 | POST | `/options/public/schema` | public | — | 是 |
| 公开配置 | POST | `/options/public/batch` | public | — | 否 |
| 内容查询 | POST | `/content/public/post-types` | public | — | 是 |
| 内容查询 | POST | `/content/public/query` | public | — | 是 |
| 站点公开 | POST | `/content/sites/public/resolve` | public | — | 是 |
| 站点公开 | POST | `/content/sites/public/manifest` | public | — | 是 |
| 权限自省 | POST | `/auth/public/permissions` | public | — | 是 |
| 系统公开 | POST | `/system/public/health` | public | — | 是 |
| 系统公开 | POST | `/system/public/openapi` | public | — | 是 |
| 应用凭证 | POST | `/auth/public/app-token` | appKey | — | 否 |
| 消费端写入 | POST | `/content/client/comments` | app | `comment:write` | 否 |
| 文件管理 | POST | `/service/admin/file-module/upsert` | session | `file:manage` | 否 |
| 文件管理 | POST | `/service/admin/file-module/delete` | session | `file:manage` | 否 |
| 应用凭证管理 | POST | `/auth/admin/api-keys` | session | `api:manage` | 否 |
| 配置管理 | POST | `/options/admin/create` | session | `config:manage` | 否 |
| 配置管理 | POST | `/options/admin/public-keys` | session | `config:manage` | 否 |
| 系统管理 | GET | `/system/admin/api-usage` | session | `system:log` | 否 |
| 站点内部 | POST | `/content/sites/webhook/publish` | internal | `x-site-internal-token` | 否 |

---

### 3.1 自定义扩展参数与方法

#### 文件归属模块与上传策略

`FileModuleDefinition`（`module.ts` 的 `fileModules` 与 `/service/admin/file-module/sync` 入参）：

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `key` | `string` | 是 | 模块键，`^[a-z][a-z0-9_]{0,31}$` |
| `label` | `string` | 是 | 展示名称，1–64 字符 |
| `order` | `number` | 否 | 排序，非负整数 |
| `maxBytes` | `number \| null` | 否 | 模块大小上限，不超过 `MAX_UPLOAD_BYTES`（10MB） |
| `policy.allowedMimes` | `readonly string[]` | 否 | 允许 MIME 子集，限 `ALLOWED_UPLOAD_MIMES` |
| `policy.allowedExtensions` | `readonly string[]` | 否 | 允许扩展名子集，限 `ALLOWED_UPLOAD_EXTENSIONS` |

方法：

| 方法 | 路径 | 鉴权 | 请求 | 响应 `result` |
| --- | --- | --- | --- | --- |
| POST | `/service/file/modules` | public | 空对象 | `{items: FileModuleOption[]}` |
| POST | `/service/file/upload-policy` | public | `{module?}` | `FileUploadPolicy` |
| POST | `/service/file/upload-token` | `file:manage` | `{module, md5, ext, sizeBytes?}` | `{fileKey, uploadUrl, token, ext}` |
| POST | `/service/file/record` | `file:manage` | `{fileName, mimeType, sizeBytes, fileUrl, storagePath, storageName?, md5?, module?}` | `FileItem` |
| POST | `/service/admin/file-module/list` | `file:manage` | 空对象 | `{items: FileModuleAdminItem[]}` |
| POST | `/service/admin/file-module/upsert` | `file:manage` | `{key, label, order?, status?, maxBytes?, policy?, version?}` | `{item: FileModuleAdminItem}` |
| POST | `/service/admin/file-module/delete` | `file:manage` | `{key}` | `{key}` |
| POST | `/service/admin/file-module/sync` | `file:manage` | `{modules: FileModuleDefinition[]}` | `{inserted, skipped}` |

文件中允许的扩展名：图片 `jpg/jpeg/png/gif/bmp/webp`、视频 `mp4/webm/ogg`、文档 `pdf/doc/docx/xls/xlsx/ppt/pptx`。错误码：`INVALID_MODULE`（400）、`MEDIA_TYPE_UNSUPPORTED`（400）、`INVALID_SIZE` / `MEDIA_VERIFY_FAILED`（400）、`FILE_REFERENCED`（409）、`CONFLICT`（409）。完整参数说明见 [`media.md`](./media.md) §6.6。

#### 系统配置项（options）

`OptionDefinition`（`module.ts` 的 `options`）：`key`、`group`、`desc`、`valueType`（`string` / `number` / `select` / `multi_select` / `text` / `secret`）、`defaultValue?`、`candidates?`。相关方法与参数：

| 方法 | 路径 | 鉴权 | 请求 | 响应 `result` |
| --- | --- | --- | --- | --- |
| POST | `/options/admin/create` | `config:manage` | `{key, value, group?, valueType?, defaultValue?, candidates?, desc?, encrypt?, isPublic?}` | `{option: OptionDto}` |
| POST | `/options/admin/public-keys` | `config:manage` | `{action: 'list' \| 'grant' \| 'revoke', key?}` | `{keys}` 或 `{key, action}` |
| POST | `/options/public/batch` | public | `{keys: string[]}` | `{values}` |
| POST | `/options/public/catalog` | public | `{group?}` | `{items}` |
| POST | `/options/public/schema` | public | `{keys?: string[]}` | `{items}` |

公开读取以 `cbos.public_option` 运行时白名单为准，仅非加密且启用项可授权；`isPublic: true` 创建时自动授权。

#### 自定义内容类型

`cbos.post_type` 的 `definition` JSON（`PostTypeDefinition`）：`key`、`labels{singular,plural,menuName}`、`isPublic`、`showUi`、`supports[]`（`title`/`editor`/`excerpt`/`thumbnail`/`custom-fields`/`page-attributes`）、`taxonomies[]`、`capabilities{read,update}`（`content:read`/`content:update`）、可选 `rewriteSlug`、`metaKeys`。方法：`POST /content/admin/post-types`（`content:read`，返回内置与 DB 合并定义）、`POST /content/public/post-types`（public，仅 `isPublic`）；内容读写按合并注册表校验 `postType`，未注册返回 400 `PARAMS_INVALID`。前端列表路由 `/content/type/:postType`，编辑页 `/content/post/{publicId}?postType=<key>`。

#### 开放 APISetting

`defineApiSetting` / `assertApiSettings` 校验的字段：`method`（`POST`/`GET`/`DELETE`）、`path`、`group`（`service|options|content|auth|system|modules`）、`auth`（`public|session|app|internal`）、`permission?`（session 必填、public 禁止）、`rateKind`（`public|read|write|upload|token|export`）、`rateLimit?{points,durationSeconds}`、`isOpen?`（仅 public 可设为 `true`）、`summary`。方法：`POST /system/public/openapi` 返回 `{endpoints: PublicApiEndpoint[]}`；`POST /auth/public/permissions` 返回当前身份权限与开放端点清单；`OPEN_API_SETTINGS` 为开放端点唯一来源，新增公开端点只需追加声明并登记契约。

---

## 4. 开放模型与扩展机制

### 4.1 四层开放模型

为避免「把后台接口批量改成公开」的高风险路径，定义四层开放模型，逐层收敛暴露面：

| 层 | 名称 | 机制 | 适用对象 | 基座改动量 |
| --- | --- | --- | --- | --- |
| L0 | 管理端直连（现状） | CloudBase Auth Bearer + 11 权限码 + 身份推导 tenantId | 基座后台 SPA | 无 |
| L1 | 配置驱动的只读/元信息开放 | `cbos.system_config` + 公开白名单 + `*_public_*` RPC + 字段白名单 | C 端客户端、小程序、消费端表单 | 小（新增只读端点与白名单） |
| L2 | 注册驱动的自定义业务 API | 业务项目根 `cloudfunctions/<name>/` + `<name>.contracts.ts` + `CM-12` `/public/*` 契约 + 模块 `database/` | 下游业务项目 | 无（基座只提供规范与公共守卫） |
| L3 | 应用凭证与开放网关 | 应用级 API Key/Secret → 受限 scope token → 配额与幂等 → 统一 API 清单 | 第三方应用、合作方、开放平台 | 中（新增凭证表/RPC 与签发端点） |

**数据流约定**：`消费端 → CloudBase HTTP 网关（OPA/CIDR/限流）→ 云函数守卫链（Cidr/Json/Rate/Auth/Tenant）→ zod 校验 → 白名单 RPC（RLS + 显式字段）→ V4 包络`。任何一层不得绕过上一层；公开端点的行过滤与字段裁剪必须在 RPC 中完成，而非依赖消费端自行 select（借鉴 Directus/Payload 实践）。

---

### 4.2 业务模块自定义 API 模板

基座不预置业务端点，但通过 `docs/guide-custom-module.md` CM-12 与下列统一契约，让每个业务模块都能按同一范式开放：

| 编号 | 端点范式 | 用途 | 消费端场景 | 权限/守卫 | 与现有模块关联 |
| --- | --- | --- | --- | --- | --- |
| G-1 | `POST /<name>/public/catalog` | 模块公开能力目录：端点、字段说明、公开配置键 | 消费端能力发现 | 公开只读 + `Rate('public')` + `TenantGuard` | `module.ts` 的 `options`、B-1 |
| G-2 | `POST /<name>/public/list` / `detail` | 字段白名单只读查询，行条件强制 `status`/归属过滤 | 小程序、C 端页面 | 公开只读 + `*_public_*` RPC（CM-12） | `modules/<group>/<name>/database/schema/` 的 RLS 与 RPC |
| G-3 | `POST /<name>/public/config` | 读取模块已公开的系统配置项 | 消费端模块参数 | 公开只读，经 `config_public_values` 白名单 | B-1/B-2、`cbos.system_config` |
| G-4 | `POST /<name>/client/<action>` | 受控写入（下单、报名、留言等），强制幂等键与配额 | 消费端业务提交 | 应用凭证 + zod 校验 + 幂等 + 审计日志 | E-2/E-3、`operation_log_insert` RPC、`packages/fn/logging.ts` |

---

## 5. 参数与权限设计要点

### 5.1 统一请求与响应契约

| 项 | 设计要点 | 代码依据 |
| --- | --- | --- |
| 传输 | 保持 `POST` + `application/json`，不另起 REST 动词风格；路径前缀由网关映射至对应云函数 | `apps/src/utils/request.ts:29-41` `requestWithTenant` |
| 包络 | V4 `{ requestId, code, message, result }`；失败仅含 `code`/`message`/`requestId`，固定文案不回显堆栈 | `README.md:144`、`packages/http/api-response.ts:22-33` |
| 分页 | 复用 `page`（1..10000）/ `pageSize`（1..100）或公开端游标 `cursor` + `limit`（1..100） | `cloudfunctions/service/routes/fields.ts:15-20` |
| 校验 | 每个端点 zod schema 集中放对应 `routes/fields.ts`，`parseBody` 归一 400 `PARAMS_INVALID`，中文错误文案不回显原值 | `cloudfunctions/service/routes/fields.ts:44-57` |
| 幂等 | 所有 L3 写端点必须带 `Idempotency-Key` 请求头或 `clientRequestId` 字段，服务端按 `(tenantId, appKey, key)` 去重 | 对应规则：AI 生成代码七大隐患第 5 项 |
| 超时 | 云函数内所有外部调用（网关验签、存储探测、站点回调）必须设置超时；消费端请求层默认 `timeoutMs=10000` | `packages/fn/tenant-session.ts:21`、`packages/http/http-client.ts:148-150` |

### 5.2 权限分层矩阵

| 身份类型 | 凭证 | 可访问范围 | 租户来源 | 典型守卫 |
| --- | --- | --- | --- | --- |
| 匿名 | 无 | 仅公开白名单端点与公开配置键；只读为主（`/auth/internal/loginReport`、C-6、A-5 除外） | 固定 `DEFAULT_TENANT_ID=1`（`packages/contracts/tenant.ts:10`） | `publicGuards()`、`TenantGuard`、`Rate('public')` |
| 应用凭证（L3） | `appKey` + 短期 token | 按 `scopes[]` 限定端点与模块，配额独立计量；禁止访问 `/admin/*` 与 `/internal/*` | 签发时绑定租户 | `ApiKeyGuard` + `ScopeGuard` + `Rate('app')` |
| 用户会话（L0/L2） | CloudBase Auth Bearer | 11 权限码控制；`platform_admin`/`tenant_owner` 全量、`support` 仅 `system:log` | `tenant_auth_resolve` 推导 | `SessionGuard(permission)` + `TenantGuard` |
| 内部服务 | 4 个服务端密钥 | `options/internal/*`、`sites/internal/unpublish`、`system/internal/snapshots/daily` | 固定租户或密钥上下文 | `InternalGuard` + `CidrGuard` |

**公开只读三元组（必须）**：每条公开端点同时满足「显式公开端点 + 行条件（如 `status='published'`）+ 字段白名单 RPC」。禁止 `SELECT *` 后交给消费端裁剪；禁止 `read` 返回布尔全放行（Payload 实践禁则）。`secret` 类配置在任何公开端点中返回 `null` 或省略，明文仅限 `/options/internal/get`。

### 5.3 限流、来源与可观测

- 分级限流（在鉴权之前执行）：公开读 120 次/60 秒（现有基线）、应用凭证写 20~60 次/60 秒、令牌签发 5~10 次/60 秒、上传 100 次/60 秒按 IP + 模块级日配额、导出/恢复 5 QPS（现有 `system/lib/constants.ts:20-26`）。
- 429 统一带 `Retry-After`（`options/index.ts:38-41` 已有范例），并区分「真实超频」与「存储/系统异常」：限流计数存储故障必须独立错误码与 info 级可观测摘要，禁止伪装成限流（历史事故教训）。
- 当前实现：`auth` 已具备来源白名单与基础限流，`system` 公开端点具备独立限流，`options` 429 输出 `Retry-After`；多实例部署时内存令牌桶不共享，后续开放 L3 前应改为集中式存储计数。
- 入口加固：CloudBase 环境级 OPA 策略可按 `input.subject.auth_type`、`input.request.path`、`input.request.client_ip` 做统一允许/拒绝（`docs.cloudbase.net/envconfig/authz-opa`），与云函数守卫形成双层防线；注意 OPA 策略不读取 `Authorization` 头，敏感鉴权仍由云函数完成。
- 日志脱敏：所有开放端点沿用 `packages/fn/logging.ts:45-67` 递归脱敏与 info 级单行 JSON 摘要，写操作经 `operation_log_insert` 落库，敏感字段（Token、密码、API Key、身份证）不得进入日志。

---

## 6. 业务规则与数据约束

| 能力 | 数据库对象（默认 schema `cbos`） | 关键约束 |
| --- | --- | --- |
| 文件归属模块目录 | `cbos.file_module`、`public.file_module_list` / `file_module_admin_list` / `file_module_upsert` / `file_module_delete` / `file_module_sync` | `ck_file_module` 仅校验格式 `^[a-z][a-z0-9_]{0,31}$`；目录字段 `policy`（`allowedMimes`/`allowedExtensions`）、`source`（`base`/`module`/`admin`）、`version`；`upsert` 支持版本 CAS 与上限校验，`sync` 仅插入缺失项，`file_record` 复验模块策略；有文件引用禁止停用或删除（409 `FILE_REFERENCED`）；基座仅幂等播种 `doc`、`attachment`，业务模块分类经 `fileModules` 声明与模块 SQL/管理端同步 |
| 自定义内容类型注册表 | `cbos.post_type`、`public.post_type_list` | 按 `(tenant_id, type_key)` 唯一，`definition` 为 `PostTypeDefinition` JSON；FORCE RLS + 撤销 PUBLIC 仅授 service_role；内容云函数合并内置类型与注册表并校验 `postType`，未注册返回 400 |
| 快照白名单配置 | `cbos.snapshot_allowed_table`、`public.ops_snapshot_export` / `ops_snapshot_restore` | `table_name` 仅格式校验，基座种子基座表、业务模块 SQL 登记业务表；导出/恢复函数从配置表读取白名单，不再在基座函数内写死业务表；恢复审计表 `cbos.snapshot_restore` 保留 FORCE RLS |
| 公开配置白名单 | `cbos.public_option`、`public.public_option_list` / `public_option_grant` / `public_option_revoke` | 仅允许非加密且已启用的 `system_config` 键；租户 1 幂等播种 21 个公开键；非白名单键静默忽略，禁止匿名写 |
| 应用凭证 | `cbos.api_key`、`public.api_key_create` / `api_key_list` / `api_key_revoke` / `api_key_resolve` | `app_key` 格式 `^ak_[a-f0-9]{32}$`，`secret_hash` 为 SHA-256 摘要；明文 `appSecret` 仅在签发响应返回一次；校验强制 `status=1` 且未过期 |
| 消费端评论 | `cbos.client_comment`、`public.client_comment_submit` | 按 `(tenant_id, app_key, client_request_id)` 唯一实现幂等；命中敏感词 `BLOCK` 返回 400；写入状态固定 `PENDING` |

全部业务表启用 `ENABLE ROW LEVEL SECURITY` 与 `FORCE ROW LEVEL SECURITY`，策略 `tenant_isolation` 基于 `current_setting('app.current_tenant', true)::bigint`；上述 RPC 均为 `SECURITY DEFINER` + 固定 `search_path = pg_catalog, cbos`，撤销 `PUBLIC` 执行权仅授予 `service_role`。

开放的 22 个端点由 `OPEN_API_SETTINGS` 统一声明，`POST /system/public/openapi` 与 `/auth/public/permissions` 均从此常量派生清单；公开端点禁止声明权限码。`defineApiSetting` / `assertApiSettings` 提供声明校验与限流档位自检，`createSharedRateLimiter` / `resolveApiRate` 提供统一限流原语，供新增端点声明时复用。

---

## 7. 可扩展性评估与风险

以下评估表保留设计口径；当前已落地项见 §3.1 与 §10.1。

### 7.1 主要风险与缓解

| 风险 | 说明 | 缓解 |
| --- | --- | --- |
| 暴露面失控 | 新增公开端点未经清单审查即上线（WordPress 插件生态教训） | F-2 输出开放清单，CI 对新增 `publicGuards()` 路由强制评审与测试 |
| 字段/行越权 | 公开 RPC 复用管理 RPC 导致 `storagePath`/`md5`/`uploaderId` 或未发布内容泄露 | 独立 `*_public_*` RPC，显式构造返回 JSON；自动化测试断言敏感字段不存在 |
| 限流失真 | 计数存储故障被伪装成 429，掩盖根因 | 存储异常独立错误码与 info 级日志；全局吞吐上限高于单 IP 上限的启动自检（Directus 实践） |
| 基座同步冲突 | 基座仓与业务项目 `cloudfunctions/` 同名函数被 `cbf` 拒绝 | L2/L3 业务端点只放业务项目根 `cloudfunctions/<name>/`，基座只改公共守卫与只读端点 |
| 动态模块削弱 DB 约束 | 放宽 `cbos.file.module` CHECK 后写入脏模块键 | RPC 层强校验目录 + `status` + CAS `version`；`auditor` 孤儿清理与引用保护继续生效 |

---

## 8. 成熟案例与开源实践对照

| 实践来源 | 关键机制 | 本方案采纳点 |
| --- | --- | --- |
| **Strapi 5** | Content-Type Builder → 自动 REST/GraphQL；`createCoreRouter` 逐路由配 `only/except/auth/policies/middlewares`；`yarn strapi routes:list` 枚举暴露面；上传 `breakpoints`/provider/两层体积限制与私有签名 URL | 公开只读与写操作分端点声明；F-2 开放端点清单；A-1/A-2 声明式上传策略；体积限制分层 |
| **Directus** | Policy→Permission：`collection + action + permissions(行规则) + fields(字段白名单) + validation + presets`；限流在认证前、单 IP + 全局 + 注册独立 + 背压 + Redis 共享计数 | 公开只读三元组；独立 `*_public_*` RPC 做行与字段过滤；第 5.3 节分级限流与启动自检 |
| **Payload 3** | `access` 函数统一作用于 Local/REST/GraphQL，返回布尔或 `where` 约束；字段级 `read:false` 直接省略；`upload` 集合的 `imageSizes` + 可选请求时动态缩放；`/api/access` 权限自省 | 禁止 `read` 返回全放行布尔；E-1 权限清单；A-1 按模块下发策略并保留按需处理参数的后路 |
| **WordPress REST API** | `register_rest_route` 强制绑定 `permission_callback` + `args` schema；插件默认公开路由需逐个关闭；核心无 REST 限流需网关补足 | 新增路由必须声明守卫与 zod schema；F-2 清单化审查；网关与函数双层限流 |
| **Supabase** | PostgREST 反射表/视图/RPC；RLS 缺失即 `anon` 全公开的反面案例；`pgrst.db_pre_request` 做配额；Storage 桶级 `allowedMimeTypes`/`fileSizeLimit` 不超过全局上限 | 全表 RLS + 显式字段白名单；A-6 模块策略不得超过全局上传上限；L3 配额控制 |
| **CloudBase OPA / HTTP 网关** | 环境级 Rego 策略统一管控 HTTP API 与 HTTP 网关，支持资源/身份/IP/入口组合；`deny` 优先；HTTP 访问服务按路径分发 | 入口层 OPA + 云函数守卫双层防护；`deny` 文案不含敏感信息 |

---

## 9. OpenAPI 3.1 定义

```yaml
openapi: 3.1.0
info:
  title: CloudbaseOne 自定义 API
  version: 1.2.0
  description: 自定义开放 API、管理 API 与服务间 webhook 接口定义。
servers:
  - url: https://{envId}.service.tcloudbase.com
    variables:
      envId:
        default: cloudbaseone-d1goqvyky371438e7
tags:
  - name: 文件目录
  - name: 公开配置
  - name: 内容查询
  - name: 站点公开
  - name: 权限自省
  - name: 系统公开
  - name: 应用凭证
  - name: 管理
  - name: 内部
security:
  - {}
paths:
  /service/file/modules:
    post:
      tags: [文件目录]
      operationId: fileModules
      summary: 获取已启用的文件归属模块目录
      security: []
      responses:
        '200':
          description: 已启用模块列表
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [items]
                        properties:
                          items:
                            type: array
                            items: { $ref: '#/components/schemas/FileModuleOption' }
        default: { $ref: '#/components/responses/Error' }
  /service/file/upload-policy:
    post:
      tags: [文件目录]
      operationId: fileUploadPolicy
      summary: 获取上传大小、类型与有效期策略
      security: []
      responses:
        '200':
          description: 上传策略
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result: { $ref: '#/components/schemas/FileUploadPolicy' }
        default: { $ref: '#/components/responses/Error' }
  /options/public/catalog:
    post:
      tags: [公开配置]
      operationId: publicCatalog
      summary: 获取公开可消费的配置项目录
      security: []
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                group: { type: string, minLength: 1, maxLength: 64 }
      responses:
        '200':
          description: 公开配置项元数据列表
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [items]
                        properties:
                          items:
                            type: array
                            items: { $ref: '#/components/schemas/PublicOptionCatalogItem' }
        default: { $ref: '#/components/responses/Error' }
  /options/public/schema:
    post:
      tags: [公开配置]
      operationId: publicSchema
      summary: 获取公开配置项的 JSON Schema 描述
      security: []
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                keys: { type: array, minItems: 1, maxItems: 100, items: { type: string, maxLength: 128 } }
      responses:
        '200':
          description: 公开配置 Schema 列表
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [items]
                        properties:
                          items:
                            type: array
                            items: { $ref: '#/components/schemas/PublicOptionSchemaItem' }
        default: { $ref: '#/components/responses/Error' }
  /options/public/batch:
    post:
      tags: [公开配置]
      operationId: publicBatch
      summary: 批量读取公开配置项的值
      security: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [keys]
              properties:
                keys: { type: array, minItems: 1, maxItems: 100, uniqueItems: true, items: { type: string, minLength: 1 } }
      responses:
        '200':
          description: 键值映射；非白名单键静默忽略
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [values]
                        properties:
                          values: { type: object, additionalProperties: true }
        default: { $ref: '#/components/responses/Error' }
  /content/public/post-types:
    post:
      tags: [内容查询]
      operationId: publicPostTypes
      summary: 获取公开内容类型及其能力定义
      security: []
      responses:
        '200':
          description: 已注册且 isPublic 的内容类型列表
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [items]
                        properties:
                          items:
                            type: array
                            items:
                              type: object
                              required: [key, labels, isPublic, showUi, supports, taxonomies, capabilities]
                              properties:
                                key: { type: string }
                                labels: { type: object, additionalProperties: { type: string } }
                                isPublic: { type: boolean }
                                showUi: { type: boolean }
                                supports: { type: array, items: { type: string } }
                                taxonomies: { type: array, items: { type: string } }
                                capabilities: { type: array, items: { type: string } }
        default: { $ref: '#/components/responses/Error' }
  /content/public/query:
    post:
      tags: [内容查询]
      operationId: publicQuery
      summary: 统一只读查询已发布公开内容
      security: []
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                postType: { type: string, default: post }
                limit: { type: integer, minimum: 1, maximum: 100, default: 20 }
                offset: { type: integer, minimum: 0, default: 0 }
                keyword: { type: string, minLength: 1, maxLength: 64 }
      responses:
        '200':
          description: 匹配的内容列表（标题或摘要包含 keyword）
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [items]
                        properties:
                          items: { type: array, items: { type: object, additionalProperties: true } }
        default: { $ref: '#/components/responses/Error' }
  /content/sites/public/resolve:
    post:
      tags: [站点公开]
      operationId: sitePublicResolve
      summary: 按 slug 解析已发布站点内容
      security: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [slug]
              properties:
                slug: { type: string, pattern: '^[a-z][a-z0-9-]{1,30}$' }
                path: { type: string, maxLength: 512 }
      responses:
        '200':
          description: 站点信息与已发布公开页面列表
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [site, path, items]
                        properties:
                          site:
                            type: object
                            required: [slug, name, domain]
                            properties:
                              slug: { type: string }
                              name: { type: string }
                              domain: { type: string, nullable: true }
                          path: { type: string, nullable: true }
                          items:
                            type: array
                            items: { $ref: '#/components/schemas/PublishedSitePage' }
        default: { $ref: '#/components/responses/Error' }
  /content/sites/public/manifest:
    post:
      tags: [站点公开]
      operationId: sitePublicManifest
      summary: 获取站点发布清单与页面校验值
      security: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [slug]
              properties:
                slug: { type: string, pattern: '^[a-z][a-z0-9-]{1,30}$' }
      responses:
        '200':
          description: 最近一次发布构建及页面清单
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [site, build, pages]
                        properties:
                          site:
                            type: object
                            required: [slug]
                            properties: { slug: { type: string } }
                          build:
                            type: object
                            required: [id, status, publishedAt]
                            properties:
                              id: { type: integer }
                              status: { type: string }
                              publishedAt: { type: string, nullable: true }
                          pages:
                            type: array
                            items:
                              type: object
                              required: [path, sizeBytes, checksum, source]
                              properties:
                                path: { type: string }
                                sizeBytes: { type: integer }
                                checksum: { type: string }
                                source: { type: string }
        default: { $ref: '#/components/responses/Error' }
  /auth/public/permissions:
    post:
      tags: [权限自省]
      operationId: publicPermissions
      summary: 获取当前身份权限码与开放端点清单
      security: []
      responses:
        '200':
          description: 匿名返回空权限码，已认证返回身份权限码
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result: { $ref: '#/components/schemas/PublicPermissionsResult' }
        default: { $ref: '#/components/responses/Error' }
  /system/public/health:
    post:
      tags: [系统公开]
      operationId: publicHealth
      summary: 轻量存活探测
      security: []
      responses:
        '200':
          description: 存活状态
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [status, timestamp]
                        properties:
                          status: { type: string, const: ok }
                          timestamp: { type: string, format: date-time }
        default: { $ref: '#/components/responses/Error' }
  /system/public/openapi:
    post:
      tags: [系统公开]
      operationId: publicOpenapi
      summary: 获取开放端点清单
      security: []
      responses:
        '200':
          description: 开放端点元数据列表
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [endpoints]
                        properties:
                          endpoints:
                            type: array
                            items: { $ref: '#/components/schemas/PublicApiEndpoint' }
        default: { $ref: '#/components/responses/Error' }
  /auth/public/app-token:
    post:
      tags: [应用凭证]
      operationId: issueAppToken
      summary: 以 appKey 与 appSecret 换取短期应用令牌
      security: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [appKey, appSecret]
              properties:
                appKey: { type: string, maxLength: 36 }
                appSecret: { type: string, maxLength: 128 }
      responses:
        '200':
          description: 短期 HMAC 令牌与权限范围
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [token, expiresIn, scopes]
                        properties:
                          token: { type: string }
                          expiresIn: { type: integer, const: 3600 }
                          scopes: { type: array, items: { type: string } }
        '400': { $ref: '#/components/responses/Error' }
        '401': { $ref: '#/components/responses/Error' }
        '429': { $ref: '#/components/responses/Error' }
  /content/client/comments:
    post:
      tags: [内容查询]
      operationId: submitClientComment
      summary: 提交消费端评论（敏感词过滤 + 幂等 + PENDING 审核态）
      security:
        - AppToken: [comment:write]
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/ClientCommentInput' }
      responses:
        '200':
          description: 评论记录；重复 clientRequestId 返回首次创建的记录
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result: { $ref: '#/components/schemas/ClientCommentResult' }
        default: { $ref: '#/components/responses/Error' }
  /service/admin/file-module/upsert:
    post:
      tags: [管理]
      operationId: upsertFileModule
      summary: 新增或更新文件归属模块
      security:
        - BearerSession: [file:manage]
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/FileModuleUpsertInput' }
      responses:
        '200':
          description: 保存后的模块项
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [item]
                        properties:
                          item: { $ref: '#/components/schemas/FileModuleOption' }
        default: { $ref: '#/components/responses/Error' }
  /service/admin/file-module/delete:
    post:
      tags: [管理]
      operationId: deleteFileModule
      summary: 删除未被文件引用的模块
      security:
        - BearerSession: [file:manage]
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [key]
              properties: { key: { type: string, pattern: '^[a-z][a-z0-9_]{0,31}$' } }
      responses:
        '200':
          description: 已删除的模块键
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [key]
                        properties: { key: { type: string } }
        default: { $ref: '#/components/responses/Error' }
  /auth/admin/api-keys:
    post:
      tags: [管理]
      operationId: manageApiKeys
      summary: 签发、列出或吊销应用凭证
      security:
        - BearerSession: [api:manage]
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [action]
              properties:
                action: { type: string, enum: [list, create, revoke] }
                appName: { type: string, minLength: 1, maxLength: 64 }
                scopes: { type: array, items: { type: string, minLength: 1 } }
                expiresAt: { type: string }
                appKey: { type: string, maxLength: 36 }
      responses:
        '200':
          description: 按 action 返回 items、凭证详情（含一次性 appSecret）或吊销结果
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result: { type: object, additionalProperties: true }
        default: { $ref: '#/components/responses/Error' }
  /options/admin/create:
    post:
      tags: [管理]
      operationId: createOption
      summary: 创建配置项；isPublic 为 true 时同步加入公开白名单
      security:
        - BearerSession: [config:manage]
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [key, value]
              properties:
                key: { type: string, minLength: 1, maxLength: 128 }
                value: { type: string, minLength: 1 }
                desc: { type: string }
                group: { type: string, pattern: '^[a-z][a-z0-9_]*$', maxLength: 64 }
                valueType: { type: string, enum: [string, number, select, multi_select, text, secret] }
                defaultValue: { type: string }
                candidates: { type: array, maxItems: 50, items: { type: string, minLength: 1 } }
                encrypt: { type: boolean }
                isPublic: { type: boolean, default: false }
      responses:
        '200':
          description: 已创建的配置项 DTO
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [option]
                        properties: { option: { type: object, additionalProperties: true } }
        default: { $ref: '#/components/responses/Error' }
  /options/admin/public-keys:
    post:
      tags: [管理]
      operationId: managePublicKeys
      summary: 列出、放行或撤销公开配置白名单
      security:
        - BearerSession: [config:manage]
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [action]
              properties:
                action: { type: string, enum: [list, grant, revoke] }
                key: { type: string, minLength: 1, maxLength: 128 }
      responses:
        '200':
          description: list 返回 keys，grant / revoke 返回 key 与 action
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result: { type: object, additionalProperties: true }
        default: { $ref: '#/components/responses/Error' }
  /system/admin/api-usage:
    get:
      tags: [管理]
      operationId: apiUsage
      summary: 按 apiPath 聚合操作日志，输出开放端点调用概览
      security:
        - BearerSession: [system:log]
      responses:
        '200':
          description: 调用次数降序的用量列表，最多 100 项
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [items]
                        properties:
                          items:
                            type: array
                            items: { $ref: '#/components/schemas/ApiUsageItem' }
        default: { $ref: '#/components/responses/Error' }
  /content/sites/webhook/publish:
    post:
      tags: [内部]
      operationId: siteWebhookPublish
      summary: 外部 CI 触发站点生成快照并差异发布
      security:
        - SiteInternalToken: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [slug]
              properties: { slug: { type: string, pattern: '^[a-z][a-z0-9-]{1,30}$' } }
      responses:
        '200':
          description: 发布构建结果
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/V4Success'
                  - type: object
                    properties:
                      result:
                        type: object
                        required: [build]
                        properties: { build: { type: object, additionalProperties: true } }
        default: { $ref: '#/components/responses/Error' }
components:
  securitySchemes:
    BearerSession:
      type: http
      scheme: bearer
      description: CloudBase Auth 会话令牌
    AppToken:
      type: http
      scheme: bearer
      description: POST /auth/public/app-token 签发的短期 HMAC 令牌
    SiteInternalToken:
      type: apiKey
      in: header
      name: x-site-internal-token
  responses:
    Error:
      description: 业务或鉴权错误
      content:
        application/json:
          schema: { $ref: '#/components/schemas/V4Error' }
  schemas:
    V4Success:
      type: object
      required: [requestId, result]
      properties:
        requestId: { type: string }
        result: { type: object }
    V4Error:
      type: object
      required: [requestId, code, message]
      properties:
        requestId: { type: string }
        code: { type: string }
        message: { type: string }
    FileModuleOption:
      type: object
      required: [key, label, order]
      properties:
        key: { type: string, pattern: '^[a-z][a-z0-9_]{0,31}$' }
        label: { type: string, maxLength: 64 }
        order: { type: integer }
        maxBytes: { type: integer, nullable: true }
        policy:
          type: object
          properties:
            allowedMimes: { type: array, items: { type: string } }
            allowedExtensions: { type: array, items: { type: string } }
    FileUploadPolicy:
      type: object
      required: [maxBytes, allowedMimes, allowedExtensions, maxPresignExpirySeconds, imageProcessOptionKeys]
      properties:
        maxBytes: { type: integer }
        allowedMimes: { type: array, items: { type: string } }
        allowedExtensions: { type: array, items: { type: string } }
        maxPresignExpirySeconds: { type: integer }
        imageProcessOptionKeys: { type: array, items: { type: string } }
    FileModuleUpsertInput:
      type: object
      required: [key, label]
      properties:
        key: { type: string, pattern: '^[a-z][a-z0-9_]{0,31}$' }
        label: { type: string, minLength: 1, maxLength: 64 }
        order: { type: integer, minimum: 0, maximum: 10000 }
        status: { type: integer, enum: [0, 1] }
        maxBytes: { type: integer, minimum: 1, nullable: true }
        policy:
          type: object
          properties:
            allowedMimes: { type: array, items: { type: string } }
            allowedExtensions: { type: array, items: { type: string } }
        version: { type: integer, minimum: 1 }
    PublicOptionCatalogItem:
      type: object
      required: [key, group, desc, valueType]
      properties:
        key: { type: string }
        group: { type: string }
        desc: { type: string }
        valueType: { type: string }
        defaultValue: { type: string }
        candidates: { type: array, items: { type: string } }
    PublicOptionSchemaItem:
      type: object
      required: [key, type, description]
      properties:
        key: { type: string }
        type: { type: string, enum: [string, number] }
        description: { type: string }
        enum: { type: array, items: { type: string } }
        default: {}
    PublicPermissionsResult:
      type: object
      required: [authenticated, permissions, endpoints]
      properties:
        authenticated: { type: boolean }
        permissions: { type: array, items: { type: string } }
        endpoints: { type: array, items: { $ref: '#/components/schemas/PublicApiEndpoint' } }
    PublicApiEndpoint:
      type: object
      required: [method, path, group, summary]
      properties:
        method: { type: string, enum: [POST, GET, DELETE] }
        path: { type: string }
        group: { type: string }
        summary: { type: string }
    PublishedSitePage:
      type: object
      required: [publicId, slug, title, excerpt, path, postType, publishedAt]
      properties:
        publicId: { type: string }
        slug: { type: string }
        title: { type: string }
        excerpt: { type: string }
        path: { type: string }
        postType: { type: string }
        publishedAt: { type: string, nullable: true }
    ClientCommentInput:
      type: object
      required: [publicId, clientRequestId, content]
      properties:
        publicId: { type: string, minLength: 1, maxLength: 128 }
        clientRequestId: { type: string, minLength: 1, maxLength: 64 }
        authorName: { type: string, maxLength: 64 }
        content: { type: string, minLength: 1, maxLength: 4000 }
    ClientCommentResult:
      type: object
      required: [id, status, createdAt]
      properties:
        id: { type: integer }
        status: { type: string, const: PENDING }
        createdAt: { type: string }
    ApiUsageItem:
      type: object
      required: [path, count, errorCount]
      properties:
        path: { type: string }
        count: { type: integer }
        errorCount: { type: integer }
```

---

## 10. 实施路线、验收与待办

### 10.1 当前实施状态

- **已实施**：开放清单 22 个公开端点、应用凭证（`/auth/admin/api-keys`、`/auth/public/app-token`）、消费端评论、文件归属模块运行时目录与策略（A-6/B-3）、公开配置白名单动态管理、自定义内容类型运行时注册、文档上传（PDF/OLE/OOXML）、快照白名单配置表与孤儿模块目录修复迁移。
- **基座质量门禁**：`pnpm run typecheck`、`pnpm run test`（51 文件 363 用例）、`pnpm run lint`（0 error，14 既有 warning）、`pnpm run build`、`pnpm run cloudbase:build`、`pnpm run cloudbase:verify`（7 函数失败 0）均通过。
- **待执行**：按序应用迁移 `0141_file_module_policy` → `0146_post_type_registry` → `0147_ops_snapshot_allowed_table` → `0148_restore_orphan_file_modules` → `0149_drop_product_file_relation_sync`；业务仓需先迁移 website/terminal-login 等自有扩展并完成 `base:sync` 后，再应用业务迁移 `0150`–`0154`。

### 10.2 分批上线顺序

1. 应用基座迁移与业务迁移后，先部署业务 `service`（已合并文件域新能力）与 `product`（售后模板公开端点 `/product/public/aftersale-template/get`）。
2. 更新并发布小程序调用新售后端点后，再部署基座 `content`（原 `/content/public/aftersale-template/get` 已随售后模板迁出基座而移除）。
3. 按需部署 `options`/`system`（本轮无新增代码部署要求，快照能力由数据库迁移生效），最后执行 `/service/file/modules`、`/service/file/upload-policy`、`/content/public/post-types`、`/system/public/openapi`、快照导出/恢复与权限自省冒烟。

### 10.3 验收核对清单

- [x] 开放端点、鉴权与权限矩阵、限流档位、响应包络与错误码与生效代码一致；开放清单由 `OPEN_API_SETTINGS` 派生并由测试校验。
- [x] 文件归属模块支持声明、运行时管理、策略收紧、版本 CAS 与声明同步；`cbos.file_module` 不再写死业务分类。
- [x] 自定义内容类型支持 `cbos.post_type` 运行时注册，内容云函数合并注册表校验 `postType`。
- [x] Options 支持动态创建、`isPublic` 创建即公开与 `/options/admin/public-keys` 授权/撤销，无需重部署。
- [x] 文档类型具备全局白名单与魔数/ZIP 目录/文件尾校验；模块策略只能收紧全局上限与类型。
- [x] 快照白名单与商品触发器已移出基座写死逻辑，业务模块通过 SQL 声明归属。
- [ ] 生产环境迁移应用与分批部署、小程序新端点发布后完成线上冒烟（见 §10.2）。
- [ ] 业务仓 website/terminal-login 等自有能力迁出与 `base:sync`（跨仓待办，记录于业务仓 `.codebuddy/memory/2026-12-28.md`）。

---

## 11. 代码索引与验证结果

| 模块 | 代码位置 |
| --- | --- |
| 开放端点清单与设置引擎 | `packages/contracts/public-api.ts`、`packages/contracts/api-settings.ts`、`packages/fn/api-settings.ts`、`packages/fn/app-auth.ts` |
| 文件目录、策略与文档核验 | `packages/contracts/file.ts`、`packages/contracts/content.ts`、`packages/shared-utils/media-verify.ts`、`cloudfunctions/service/routes/file.ts`、`cloudfunctions/service/routes/fields.ts`、`cloudfunctions/service/lib/media.ts`、`cloudfunctions/service/lib/storage.ts`、`cloudfunctions/service/lib/rpc.ts` |
| 公开配置与白名单 | `cloudfunctions/options/routes/public.ts`、`cloudfunctions/options/routes/admin.ts`、`cloudfunctions/options/routes/fields.ts`、`cloudfunctions/options/lib/store.ts` |
| 内容查询、类型注册、评论与站点公开 | `cloudfunctions/content/routes/public.ts`、`cloudfunctions/content/routes/fields.ts`、`cloudfunctions/content/routes/post-types.ts`、`cloudfunctions/content/routes/posts.ts`、`cloudfunctions/content/lib/post-type-registry.ts`、`cloudfunctions/content/routes/client.ts`、`cloudfunctions/content/routes/sites/public.ts`、`cloudfunctions/content/routes/sites/webhook.ts`、`cloudfunctions/content/routes/miniprogram.ts` |
| 权限自省与应用凭证 | `cloudfunctions/auth/routes/public.ts`、`cloudfunctions/auth/routes/api-keys.ts`、`cloudfunctions/auth/middleware/guards.ts` |
| 系统公开与管理 | `cloudfunctions/system/routes.ts`、`cloudfunctions/system/middleware/guards.ts`、`cloudfunctions/system/lib/api-usage.service.ts` |
| 数据库迁移与最终态 schema | `packages/database/migrations/0141_file_module_policy.sql`、`0146_post_type_registry.sql`、`0147_ops_snapshot_allowed_table.sql`、`0148_restore_orphan_file_modules.sql`、`0149_drop_product_file_relation_sync.sql`；`packages/database/schema/0024_files_domain.sql`、`0025_files_rpc.sql`、`0034_ops_snapshot_export.sql`、`0035_snapshot_allowed_table.sql`、`0036_post_type_registry.sql`、`0084_snapshot_restore.sql` |
| 契约与权限矩阵 | `packages/contracts/file.ts`、`packages/contracts/content.ts`、`packages/contracts/permission.ts` |
| 前端消费入口 | `apps/src/hooks/useFileModules.ts`、`apps/src/pages/Uploads/services/file.service.ts`、`apps/src/pages/Uploads/services/file-upload.ts`、`apps/src/pages/Options/hook/usePublicOptionKeys.ts` |

质量门禁（基座仓）：typecheck 通过；lint 0 error（14 条既有 warning）；test 51 文件 363 用例通过；build 通过；cloudbase:build 通过；cloudbase:verify 7 个函数失败 0。线上迁移 `0141`、`0146`–`0149` 与云函数部署尚未执行，部署完成后再补充线上冒烟结果。
