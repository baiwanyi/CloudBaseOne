# 自定义 API 开放方案（Custom API Openness Plan）

| 元数据 | 值 |
| --- | --- |
| 状态 | 全量代码已实施并通过质量门禁；数据库迁移待放行后应用、云函数待分批部署 |
| 版本 | 1.2.0 |
| 日期 | 2026-12-28 |
| 适用范围 | 基座仓 `cloudbaseone` 的 5 个 HTTP 云函数、3 类扩展注册机制、以及业务项目根 `cloudfunctions/`、`modules/` |
| 事实来源 | 以当前生效代码为准；本文所有「现状」结论均标注代码位置，所有「新增」条目均为建议，尚未实施 |
| 需求等级 | RFC 2119：必须（MUST）、禁止（MUST NOT）、应当（SHOULD）、可以（MAY） |

---

## 目录

- [1. 方案目标与边界](#1-方案目标与边界)
- [2. 现状事实基线](#2-现状事实基线)
- [3. 开放模型与分层](#3-开放模型与分层)
- [4. 接口清单与模块分组](#4-接口清单与模块分组)
- [5. 参数与权限设计要点](#5-参数与权限设计要点)
- [6. 可扩展性评估](#6-可扩展性评估)
- [7. 成熟案例与开源实践对照](#7-成熟案例与开源实践对照)
- [8. 落地建议与实施路线](#8-落地建议与实施路线)
- [9. 验收核对清单与开放问题](#9-验收核对清单与开放问题)

---

## 1. 方案目标与边界

### 1.1 目标

把基座当前「编译期写死、仅管理端可用」的能力，梳理为面向**消费端**可配置、可查询、受控调用的自定义 API 体系。核心诉求来自 Uploads 模块的模块选项配置：文件归属模块 `avatar/product/doc/attachment` 目前硬编码在 4 处源码及 1 处数据库 CHECK 约束中，消费端无法按业务增减上传分类或调整上传策略。

### 1.2 消费端定义与本方案假设

「消费端」在项目语境下有两种合理解释，本方案同时覆盖，不预先排他：

| 解释 | 具体对象 | 对应能力层 |
| --- | --- | --- |
| A. 下游业务项目 / 生态开发者 | 基于 `cloudbaseone` 基座初始化出的业务项目（`cloudbaseone-cli` 生成的 `cloudfunctions/`、`modules/`），以及在其上二次开发的团队 | `defineGroupModule.options`、`definePostType`、`modules/**/database/**`、根 `cloudfunctions/<name>/`、模块公开 `/public/*` 端点 |
| B. C 端客户端 / 第三方应用 | Web 前台、小程序、App、外部合作系统与 Headless 消费端 | 公开只读端点、应用级凭证、开放 API 清单、上传策略下发 |

若实际只需其中一类，按第 4 节分组裁剪即可：仅 A 时保留 G 组与 B/D 组配置扩展接口；仅 B 时保留 A/B/C/D/E/F 组公开与凭证接口。

**口径演进（2026-12-28）**：先按窄口径上线 P0 只读开放（8 端点）；随后用户确认扩大为全量实施，解除两项窄口径约束，纳入 Uploads 动态模块目录（A-6）、应用凭证（E-2/E-3）、消费端评论（C-6）与站点发布 webhook（D-3），并允许数据库迁移与分批上线。

### 1.2.1 全量实施架构与状态

参照 Strapi `compose-endpoint`、Medusa `defineMiddlewares`、Directus `createRateLimiter` 与 Payload `access` 的开源实践，新增声明式设置引擎：

- `packages/contracts/api-settings.ts`：`ApiSetting`、`ApiAuthMode`、`ApiRateKind`、`API_RATE_PRESETS`
- `packages/fn/api-settings.ts`：`defineApiSetting`、`assertApiSettings`、`createSharedRateLimiter`、`resolveApiRate`（启动期校验与限流档位自检）
- `packages/contracts/public-api.ts`：`OPEN_API_SETTINGS` 作为开放清单唯一事实来源，`PUBLIC_API_ENDPOINTS` 由其派生，`POST /system/public/openapi` 与 `/auth/public/permissions` 自动同步
- `packages/fn/app-auth.ts`：appKey/appSecret 生成、SHA-256 摘要、HMAC 短期令牌签发与常量时间校验

已实施接口（22 个开放端点 + 管理/应用凭证端点）：A-1/A-2/A-6、B-1/B-3（并入 `admin/create.isPublic` 与 `admin/public-keys`）/B-4、C-1/C-2/C-6、D-1/D-2/D-3、E-1/E-2/E-3、F-1/F-2/F-3；模块声明规范见 `docs/guide-custom-module.md` CM-13。

数据库迁移（schema 与 migrations 同步）：`0136_file_module_settings`、`0137_public_option`、`0138_api_key`、`0139_client_comment`；对应最终态 schema `0024`、`0025`、`0014`、`0015`、`0016`。

### 1.3 边界与禁止项

- **禁止**把管理端端点（`file:manage`、`config:manage`、`system:log`、`snapshot:manage` 等）直接开放为匿名接口；公开能力必须走独立 `/public/*` 端点与 `*_public_*` RPC。
- **禁止**在前端或消费端暴露 `OPTIONS_ADMIN_KEY`、`OPTIONS_ENCRYPTION_KEY`、`SITE_INTERNAL_TOKEN`、`SYSTEM_OPS_KEY`、`CLOUDBASE_APIKEY` 等服务端密钥；现有 4 个内部端点保持内部专用。
- **禁止**修改基座 `packages/contracts/` 与 `packages/database/` 以承载业务 API；业务接口契约放 `cloudfunctions/<name>/<name>.contracts.ts`，业务 SQL 放 `modules/<group>/<name>/database/`（`docs/guide-custom-module.md` CM-06、CM-09）。
- **禁止**在未明确要求时新增兜底与向后兼容层；新增接口必须能追溯到具体消费端场景。

---

## 2. 现状事实基线

### 2.1 端点与响应契约

| 云函数 | HTTP 路径 | 端点数 | 公开免登录 | 内部密钥 | 主要职责 |
| --- | --- | ---: | ---: | ---: | --- |
| `auth` | `/auth` | 9 | 1（`/auth/internal/loginReport` 写） | 0 | 会话探测、登录上报、租户用户/角色/登录日志 |
| `options` | `/options` | 14 | 1（`/options/public/batch`） | 2（`internal/get`、`internal/seed`） | 系统配置、加密、历史与导入导出 |
| `service` | `/service` | 7 | 1（`/service/file/signed-url`） | 0 | 文件直传凭证、登记、列表、详情、删除、用量 |
| `system` | `/system` | 12 | 0 | 1（`internal/snapshots/daily`） | 操作日志、审计、监控、用量、数据快照 |
| `content` | `/content` | 54 | 14（`/content/public/*`、`/content/posts*`） | 1（`sites/internal/unpublish`） | 内容、媒体、菜单、发现、小程序、静态站点 |
| `auditor` | 事件触发 | 0 | — | — | 失败队列扫描、孤儿清理、每日快照 |

合计 **96 个 HTTP 端点 + 1 个事件入口**，全部通过 `defineFunction` + `withPath(event, readHttpPath(event))` 补回网关剥掉的前缀（如 `cloudfunctions/service/index.ts:34,69`、`cloudfunctions/content/index.ts:68-70`）。响应统一为 V4 四字段包络 `{ requestId, code, message, result }`，由 `packages/http/api-response.ts:22-33` 的 `unwrapFunctionResponse` 以 `'result' in body` 判成功。

### 2.2 身份、权限与租户链路

- 身份解析：`packages/fn/tenant-auth.ts:94-126` → `createGatewayUidVerifier`（`packages/fn/tenant-session.ts:27-58`，5 秒超时、token 哈希 30 秒缓存）调 `https://<envId>.api.tcloudbasegateway.com/auth/v1/user/me` → RPC `tenant_auth_resolve` → 仅 `status=ACTIVE` 且角色在 `platform_admin`/`tenant_owner`/`support` 白名单内返回 `TenantIdentity`，失败 fail-closed。
- 权限矩阵：`packages/contracts/permission.ts:9-37` 定义 10 个权限码与 3 角色矩阵，是唯一事实来源；`tenantId` 必须由服务端身份推导，请求体禁止传入（`cloudfunctions/auth/routes/tenant.ts:4-5`）。
- 守卫链：`cloudfunctionone/runtime/middleware` 提供 `CidrGuard`、`JsonGuard`、`RateGuard`、`AdminGuard`、`SessionGuard`、`InternalGuard`、`TenantGuard`；`options` 的 429 通过 `scope.retryAfterSeconds` 输出 `Retry-After`（`cloudfunctions/options/index.ts:38-41`）。
- 数据层：CloudBase 文档库仅存审计失败队列与用量缓存；PostgreSQL（默认 schema `cbos`，`scripts/pg-schema.ts:7`）承载 24 张业务表、90 个 `SECURITY DEFINER` RPC 与全表 `tenant_isolation` RLS（`current_setting('app.current_tenant', true)`）。

### 2.3 现有可扩展机制（可复用资产）

| 扩展点 | 定义位置 | 运行方式 | 消费端现状 |
| --- | --- | --- | --- |
| 模块可添加配置项目录 | `packages/register/define-module.ts:8-13`、`packages/register/types.ts:23-30`、`module.ts` 的 `options` | `collectModuleOptionsFromDefinitions` → `useAppRegister().moduleOptions` → `buildOptionCatalog`（`apps/src/pages/Options/optionCatalog.ts:18-42`）→ `/options` 二级下拉 → `POST /options/admin/create` 写 `cbos.system_config` | 仅管理端；`cloudbase:init` 不自动播种（CM-05、CD-04）；匿名读取须改 `PUBLIC_OPTION_KEYS` 并重部署 `options` |
| 自定义内容类型 | `packages/register/define-post-type.ts:53-89`、`packages/register/post-types.ts:10-31` | `buildPostTypeRegistry(CUSTOM_POST_TYPES)` → `/content/admin/post-types`（全量）与 `/content/public/post-types`（仅 `isPublic`） | 代码级注册，需重新部署 `content`；公开端已下发 |
| 模块 SQL 归属 | `packages/database/` 与各 `modules/<group>/<name>/database/` | 通过 CloudBase MCP 按文件名全局升序应用公共库与模块 SQL | 业务项目侧可用，迁移文件名全项目唯一 |
| 业务云函数 | `cloudfunctions/<name>/`、根 `cbf` 扫描 | HTTP 触发路径 `/<name>`，与基座函数并列部署 | `docs/guide-custom-module.md` CM-12 已要求对外模块提供 `/public/*` 只读 JSON 端点与 `*_public_*` RPC |
| 公开配置白名单 | `cloudfunctions/options/lib/constants.ts:18-26` | 21 个键（6 站点元信息 + 15 图片处理键）；`PUBLIC_OPTION_KEYS` 白名单过滤、非白名单静默忽略 | `/options/public/batch` 已开放；`apps/src/hooks/useImageProcess.ts` 消费 15 个图片参数 |

### 2.4 Uploads 模块选项现状与缺口（核心痛点）

| 约束项 | 当前硬编码位置 | 值 |
| --- | --- | --- |
| 文件归属模块类型 | `packages/contracts/file.ts` `BASE_FILE_MODULES`、`packages/register/types.ts` `ModuleDefinition.fileModules` | 基座仅 `doc` / `attachment`；业务分类由模块声明与模块 SQL 扩展 |
| 服务端入参格式 | `cloudfunctions/service/routes/fields.ts` `fileModuleSchema` | 正则 `^[a-z][a-z0-9_]{0,31}$`，启用目录由 `cbos.file_module` 强校验 |
| 前端上传/筛选选项 | `apps/src/pages/Uploads/FilesPage.tsx`、`layout/FilesTable.tsx`、`layout/FileDetailDialog.tsx` | 统一读 `POST /service/file/modules` 返回的目录与标签，无前端硬编码 |
| 数据库 CHECK 约束 | `packages/database/schema/0024_files_domain.sql:25` | `module ~ '^[a-z][a-z0-9_]{0,31}$'`，启用取值由 `cbos.file_module` 强校验 |
| 上传策略常量 | `packages/contracts/content.ts:121-150` | 桶 `cms`；5 类图片 + 3 类视频 + PDF/OLE/OOXML 文档；`MAX_UPLOAD_BYTES=10MB`；`MAX_PRESIGN_EXPIRY_SECONDS=900`；`UPLOAD_RATE_LIMIT=20/60s` |
| 服务端核验 | `cloudfunctions/service/lib/media.ts:26-28,91-134` | `uploads/{tenantId}/{md5[0:2]}/{md5}.{ext}`；Magic Bytes + 文件尾 + 大小一致性校验，失败删除云对象并抛 400 |
| 设计约束文档 | `docs/media.md:28-36,73` | 明确「仅 CloudBase 单一提供者」「禁止运行时存储配置页」「静态白名单」 |

结论：Uploads 模块目录已由运行时 `cbos.file_module` 与 `file_module_*` RPC 驱动，基座仅内置 `doc`/`attachment`；业务模块分类经 `defineModule.fileModules` 声明并由模块 SQL 播种，前端标签统一读 `POST /service/file/modules`。它与 `defineModule.options` 体系相互独立，前端 `Options` 页的「模块配置项」只决定 `cbos.system_config` 中可新增的键，不参与文件模块枚举。

---

## 3. 开放模型与分层

为避免「把后台接口批量改成公开」的高风险路径，定义四层开放模型，逐层收敛暴露面：

| 层 | 名称 | 机制 | 适用对象 | 基座改动量 |
| --- | --- | --- | --- | --- |
| L0 | 管理端直连（现状） | CloudBase Auth Bearer + 10 权限码 + 身份推导 tenantId | 基座后台 SPA | 无 |
| L1 | 配置驱动的只读/元信息开放 | `cbos.system_config` + 公开白名单 + `*_public_*` RPC + 字段白名单 | C 端客户端、小程序、消费端表单 | 小（新增只读端点与白名单） |
| L2 | 注册驱动的自定义业务 API | 业务项目根 `cloudfunctions/<name>/` + `<name>.contracts.ts` + `CM-12` `/public/*` 契约 + 模块 `database/` | 下游业务项目 | 无（基座只提供规范与公共守卫） |
| L3 | 应用凭证与开放网关 | 应用级 API Key/Secret → 受限 scope token → 配额与幂等 → 统一 API 清单 | 第三方应用、合作方、开放平台 | 中（新增凭证表/RPC 与签发端点） |

**数据流约定**：`消费端 → CloudBase HTTP 网关（OPA/CIDR/限流）→ 云函数守卫链（Cidr/Json/Rate/Auth/Tenant）→ zod 校验 → 白名单 RPC（RLS + 显式字段）→ V4 包络`。任何一层不得绕过上一层；公开端点的行过滤与字段裁剪必须在 RPC 中完成，而非依赖消费端自行 select（借鉴 Directus/Payload 实践）。

---

## 4. 接口清单与模块分组

### 4.0 本期已实施清单

下列 8 个端点已按零迁移、纯只读口径上线，统一 `POST + JSON + V4 四字段包络`，公开只读、无任何管理面或内部密钥访问；端点清单由 `packages/contracts/public-api.ts` 的 `PUBLIC_API_ENDPOINTS` 集中声明，并经 `POST /system/public/openapi` 下发。

| 编号 | 端点 | 返回内容 | 关联 |
| --- | --- | --- | --- |
| A-1 | `POST /service/file/modules` | `{ items: FileModuleOption[] }`，模块目录取自 `cbos.file_module` 启用项 | `packages/contracts/file.ts`、Uploads 上传/筛选下拉与用量标签 |
| A-2 | `POST /service/file/upload-policy` | `FileUploadPolicy`：大小上限、MIME/扩展名白名单、签名有效期、图片处理参数键 | `packages/contracts/content.ts`、`IMAGE_PROCESS_OPTION_KEYS` |
| B-1 | `POST /options/public/catalog` | `{ items: PublicOptionCatalogItem[] }`，按 `PUBLIC_OPTION_KEYS` 与非加密过滤，可按 `group` 筛选 | `SYSTEM_OPTION_DEFINITIONS`、`/options/public/batch` |
| B-4 | `POST /options/public/schema` | `{ items: PublicOptionSchemaItem[] }`，JSON Schema 描述（type/enum/description/default） | `PUBLIC_OPTION_KEYS`、消费端表单生成 |
| C-1 | `POST /content/public/post-types` | 在既有公开端点补充 `supports`/`taxonomies`/`capabilities` 白名单字段 | `POST_TYPE_REGISTRY` |
| E-1 | `POST /auth/public/permissions` | `{ authenticated, permissions, endpoints }`，匿名返回空权限码 | `PUBLIC_API_ENDPOINTS`、`ROLE_PERMISSION_MATRIX` |
| F-1 | `POST /system/public/health` | `{ status, timestamp }`，按 IP 60 次/分钟限流 | 外部监控与重试前探活 |
| F-2 | `POST /system/public/openapi` | `{ endpoints: PUBLIC_API_ENDPOINTS }`，开放端点清单 | 全组公开端点、`__tests__/public-api.test.ts` 一致性校验 |

同时补齐 `auth` 全局守卫：来源白名单 `AUTH_ALLOWED_CIDRS`（未配置放行）与按 IP 120 次/分钟基础限流（`cloudfunctions/auth/middleware/guards.ts`）。

### 4.1 全量候选清单与模块分组

下列各组按现有云函数与业务域划分，包含本期已实施与后续阶段候选条目；所有新增端点沿用当前「POST + JSON + V4 四字段包络」约定；「关联」列说明与现有模块/表的依赖关系。**除 4.0 列出的 8 个端点外，其余条目均为后续阶段候选，尚未实施。**

### A. Uploads / 文件服务（`cloudfunctions/service`）

| 编号 | 建议端点 | 用途 | 消费端场景 | 主要参数 | 权限/守卫 | 与现有模块关联 |
| --- | --- | --- | --- | --- | --- | --- |
| A-1 | `POST /service/file/modules` | 返回已启用的文件归属模块目录（key、label、order、是否允许匿名、单文件大小上限、允许 MIME/扩展名） | C 端上传组件按业务分类动态渲染，替代前端写死 `FILE_MODULES` | 无（可按 `group` 过滤） | 公开只读；`Rate('public')` + `TenantGuard` | `cbos.system_config` 模块选项；`/file/upload-token`、`/file/record`、`/file/list`、`/file/usage` |
| A-2 | `POST /service/file/upload-policy` | 下发上传策略：大小上限、MIME/扩展名白名单、直传签名有效期、CDN 域名、图片处理参数键 | 上传前 L1 预检，消除前后端策略漂移 | 可选 `module` | 公开只读（不含密钥与私有桶路径） | `packages/contracts/content.ts:121-150`、`IMAGE_PROCESS_OPTION_KEYS`、`/options/public/batch` |
| A-3 | `POST /service/file/public/list` | 按 `module`/关键词分页查询公开文件，字段白名单剔除 `storagePath`、`md5`、`uploaderId` | 公开素材库、商品/文章封面选择、小程序图库 | `module?`、`keyword?`、`page`、`pageSize`、`cursor?` | 公开只读 + `*_public_*` RPC（CM-12）+ 仅 `published/公开` 行条件 | `cbos.file`、`cbos.file_relation`、`file_list` RPC |
| A-4 | `POST /service/file/public/get` | 公开文件详情与临时访问链接（替代直接暴露 `/file/signed-url` 全量 id 枚举） | 详情页受控访问、防盗链场景 | `id`、`expiresInSeconds?`（60~900） | 公开只读 + 限流 + 仅公开文件 | `/service/file/signed-url`、`/service/file/get` |
| A-5 | `POST /service/file/client-presign` | 消费端直传签发：按应用凭证限定 `module` 与体积，带 `Idempotency-Key` 防重复登记 | 小程序/第三方应用上传，不向其发放 `file:manage` | `module`、`md5`、`ext`、`fileName`、`sizeBytes`、`clientRequestId` | 应用凭证（L3）+ 模块级配额 + 复用 `verifyUploadedImage` | `/file/upload-token`、`/file/record`、`cbos.file` |
| A-6 | `POST /service/admin/file-modules` | 运行时增删改文件归属模块选项（key/label/order/status/策略覆盖）并 CAS 版本更新 | 业务项目安装/启用新上传分类（如 `news_cover`、`id_card`） | `key`、`label`、`order`、`status`、`version`、`policy?` | `file:manage` + `config:manage` 双权限校验或独立 `api:manage` | `cbos.system_config`、`cbos.file.module` CHECK、A-1 |

> **关键约束**：A-6 只有在 `cbos.file.module` 的 CHECK 约束改为「格式校验 + RPC 白名单校验」后才可实施；必须同步更新 `packages/database/schema/0024_files_domain.sql` 与 `packages/database/migrations/`（项目约定：migrations 与 schema 同步）。阶段一建议先落地 A-1~A-4 的只读查询，前端仍保留编译期枚举做兜底校验。

### B. 系统配置 / Options（`cloudfunctions/options`）

| 编号 | 建议端点 | 用途 | 消费端场景 | 主要参数 | 权限/守卫 | 与现有模块关联 |
| --- | --- | --- | --- | --- | --- | --- |
| B-1 | `POST /options/public/catalog` | 输出公开可消费的配置目录（key、desc、valueType、candidates、group），不含 `secret` | C 端动态表单、主题选项、图片处理参数说明 | `group?` | 公开只读 + `PUBLIC_OPTION_KEYS` 过滤 | `SYSTEM_OPTION_DEFINITIONS`、`module.ts options`、`buildOptionCatalog` |
| B-2 | `POST /options/public/batch` | **已存在**：批量读取 21 个公开白名单键 | 站点元信息、图片处理参数（`useImageProcess`） | `keys: string[]`（1..100 不重复） | 公开只读 + `Rate('public')` | `/options/internal/get`（服务端解密）、`config_public_values` RPC |
| B-3 | `POST /options/admin/define` | 运行时注册模块配置项定义（目录与默认值一并落库），配合 CAS 与历史记录 | 业务模块安装向导、消费端自助开通新配置项 | `key`、`group`、`desc`、`valueType`、`defaultValue?`、`candidates?` | `config:manage` | `CM-05` 静态目录、`cbos.system_config`、`cbos.system_config_history` |
| B-4 | `POST /options/public/schema` | 按公开白名单生成 JSON Schema / zod 描述，供消费端生成类型与表单校验 | SDK 生成、第三方接入校验 | `keys?` | 公开只读 | `cloudfunctions/options/routes/fields.ts`、`docs/authentication.md` |

> 现有 `PUBLIC_OPTION_KEYS` 是编译期数组，若需按模块动态开放公开键，应在 `cbos.system_config` 增加 `is_public` 字段并走 RPC 过滤，而不是在运行期修改源码数组（当前 `docs/guide-custom-module.md:622` 要求重部署 `options`）。

### C. 内容 / Content（`cloudfunctions/content`）

| 编号 | 建议端点 | 用途 | 消费端场景 | 主要参数 | 权限/守卫 | 与现有模块关联 |
| --- | --- | --- | --- | --- | --- | --- |
| C-1 | `POST /content/public/post-types` | **已存在**：下发 `isPublic` 内容类型；建议扩展返回 `supports`/`taxonomies`/`capabilities` 白名单字段 | 消费端按内容类型动态渲染列表与表单 | 无 | 公开只读 | `POST_TYPE_REGISTRY`、`definePostType`、`/content/admin/post-types` |
| C-2 | `POST /content/public/query` | 统一只读查询：固定 `status='published'` 与 `visibility='public'`，显式字段白名单与游标分页 | 官网、小程序、Headless 客户端统一入口 | `postType`、`taxonomy?`、`termSlug?`、`cursor?`、`limit`（1..100） | 公开只读 + `*_public_*` RPC + 限流 | `content_public_list`、`content_public_detail`、`content_term_public_list` |
| C-3 | `POST /content/public/terms/tree` | 分类/标签树形结构（含父级与排序） | 导航、筛选面板 | `taxonomy`、`parentId?` | 公开只读 | `content_term_public_list`、`cbos.term_taxonomy` |
| C-4 | `POST /content/public/search` | 关键词检索 + 搜索热词上报（复用已有 `search_log`） | 消费端站内搜索 | `keyword`（1..64）、`postType?`、`limit` | 公开只读 + 独立更严限流 | `/content/public/search/log`、`/content/public/search/hot` |
| C-5 | `POST /content/public/announcements` | **已存在**：公告列表 | 消费端公告栏 | 无 | 公开只读 | `content/routes/discovery.ts:74-83` |
| C-6 | `POST /content/client/comments` | 消费端评论提交，先过敏感词检测与审核队列，带幂等键 | C 端互动、商品评价 | `publicId`、`authorId?`、`content`、`clientRequestId` | 应用凭证 + 审核态 `PENDING` + 敏感词 `BLOCK/REVIEW` | `/content/admin/sensitive/check`、`/content/admin/audit/decide`、`cbos_audit_log` |

### D. 静态站点 / Sites（`cloudfunctions/content` 的 `sites` 域）

| 编号 | 建议端点 | 用途 | 消费端场景 | 主要参数 | 权限/守卫 | 与现有模块关联 |
| --- | --- | --- | --- | --- | --- | --- |
| D-1 | `POST /content/sites/public/resolve` | 按域名与路径解析当前已发布的站点页面/模板（只读） | 边缘渲染、CDN 回源、第三方嵌入 | `host?`、`path` | 公开只读 + 来源/域名白名单 | `site_published_posts`、`site_build_pages`、`/sites/builds/pages` |
| D-2 | `POST /content/sites/public/manifest` | 返回站点发布清单（构建号、页面路径、资源哈希、发布时间） | 客户端离线缓存、增量同步 | `slug` | 公开只读或站点令牌 | `cbos.static_site_builds`、`/sites/builds/list|pages` |
| D-3 | `POST /content/sites/webhook/publish` | 外部 CI 触发预览/差异发布，签名 + 幂等 | Git 仓库推送后自动发布站点 | `siteId`、`buildId?`、`eventId`、签名头 | `x-site-internal-token` 或独立 webhook 密钥 + CIDR | `/sites/builds/preview|publish`；复用 `createInternalGuard` 模式（`content/middleware/guards.ts:65-80`） |

### E. 认证与应用凭证 / Auth（`cloudfunctions/auth`）

| 编号 | 建议端点 | 用途 | 消费端场景 | 主要参数 | 权限/守卫 | 与现有模块关联 |
| --- | --- | --- | --- | --- | --- | --- |
| E-1 | `POST /auth/public/permissions` | 返回当前身份/凭证可见的权限码与端点清单（借鉴 Payload `/api/access`） | 消费端自适应展示可用能力，避免硬编码 | 无 | 公开/会话均可，返回按身份裁剪 | `ROLE_PERMISSION_MATRIX`、F-2 开放清单 |
| E-2 | `POST /auth/admin/api-keys` | 应用凭证签发/轮换/吊销（新增 `cbos.api_key` 表与 `api_key_*` RPC） | 开放平台接入管理 | `appName`、`scopes[]`、`expiresAt`、`status` | 新增 `api:manage` 权限码并登记 `PermissionCode` 与角色矩阵 | `cbos.tenant`、L3 全组端点 |
| E-3 | `POST /auth/public/app-token` | 应用 Key/Secret 换取短期受限访问令牌（仅公开端点 scope，绑定应用 ID 与配额） | 第三方服务端调用只读/受限写 API | `appKey`、`appSecret`、`scopes?` | 服务端密钥校验 + 独立限流 + 令牌签名 | E-2、`tenant_auth_resolve`（租户固定） |

> `auth` 当前**无任何限流与 CIDR 白名单**（`cloudfunctions/auth/index.ts:42-48`）；E-2/E-3 开放前必须先补齐 `ApiKeyGuard` 与独立令牌桶，否则会放大爆破风险。

### F. 运维与开放元信息 / System（`cloudfunctions/system`）

| 编号 | 建议端点 | 用途 | 消费端场景 | 主要参数 | 权限/守卫 | 与现有模块关联 |
| --- | --- | --- | --- | --- | --- | --- |
| F-1 | `POST /system/public/health` | 轻量存活探测，仅返回状态与时间戳，不含内存指标、QPS、PII | 外部监控、消费端重试前探活 | 无 | 公开只读 + 严格限流 | `/system/cloudbase/monitor`（现需 `system:log`） |
| F-2 | `POST /system/public/openapi` | 输出已开放端点清单与参数 schema（借鉴 Strapi `routes:list`、OpenAPI 3.1） | 第三方接入、SDK 自动生成、暴露面审计 | `group?` | 公开只读或应用凭证；仅列公开/凭证端点 | 各云函数 `routes/*.ts` 与 `fields.ts`；`docs/authentication.md`、`docs/options.md` 已有 OpenAPI 3.1 先例 |
| F-3 | `POST /system/admin/api-usage` | 按应用/端点统计调用次数、429 次数与配额余量 | 开放平台计费、限流运营 | `appKey?`、`startDate`、`endDate`、`page`、`pageSize` | `system:log` | `cbos.operation_log`、`cbos.log_export_audit`、限流计数 |

### G. 业务模块自定义 API 模板（业务项目 `modules/<group>/<name>/` + `cloudfunctions/<name>/`）

基座不预置业务端点，但通过 `docs/guide-custom-module.md` CM-12 与下列统一契约，让每个业务模块都能按同一范式开放：

| 编号 | 建议端点范式 | 用途 | 消费端场景 | 权限/守卫 | 与现有模块关联 |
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
| 用户会话（L0/L2） | CloudBase Auth Bearer | 10 权限码控制；`platform_admin`/`tenant_owner` 全量、`support` 仅 `system:log` | `tenant_auth_resolve` 推导 | `SessionGuard(permission)` + `TenantGuard` |
| 内部服务 | 4 个服务端密钥 | `options/internal/*`、`sites/internal/unpublish`、`system/internal/snapshots/daily` | 固定租户或密钥上下文 | `InternalGuard` + `CidrGuard` |

**公开只读三元组（必须）**：每条公开端点同时满足「显式公开端点 + 行条件（如 `status='published'`）+ 字段白名单 RPC」。禁止 `SELECT *` 后交给消费端裁剪；禁止 `read` 返回布尔全放行（Payload 实践禁则）。`secret` 类配置在任何公开端点中返回 `null` 或省略，明文仅限 `/options/internal/get`。

### 5.3 限流、来源与可观测

- 分级限流（在鉴权之前执行）：公开读 120 次/60 秒（现有基线）、应用凭证写 20~60 次/60 秒、令牌签发 5~10 次/60 秒、上传 100 次/60 秒按 IP + 模块级日配额、导出/恢复 5 QPS（现有 `system/lib/constants.ts:20-26`）。
- 429 统一带 `Retry-After`（`options/index.ts:38-41` 已有范例），并区分「真实超频」与「存储/系统异常」：限流计数存储故障必须独立错误码与 info 级可观测摘要，禁止伪装成限流（历史事故教训）。
- 补齐缺口：`auth` 无限流与 CIDR、`system` 无 CIDR、`service` 的 `SERVICE_ALLOWED_CIDRS` 未配置时默认放行；多实例部署时内存令牌桶不共享，L3 开放前应改为集中式存储计数。
- 入口加固：CloudBase 环境级 OPA 策略可按 `input.subject.auth_type`、`input.request.path`、`input.request.client_ip` 做统一允许/拒绝（`docs.cloudbase.net/envconfig/authz-opa`），与云函数守卫形成双层防线；注意 OPA 策略不读取 `Authorization` 头，敏感鉴权仍由云函数完成。
- 日志脱敏：所有开放端点沿用 `packages/fn/logging.ts:45-67` 递归脱敏与 info 级单行 JSON 摘要，写操作经 `operation_log_insert` 落库，敏感字段（Token、密码、API Key、身份证）不得进入日志。

---

## 6. 可扩展性评估

评分口径：高 = 现有机制即可支撑；中 = 需少量基座改动或配置扩展；低 = 需数据库迁移、基座同步或新型鉴权体系。

| 能力组 | 消费端价值 | 实施复杂度 | 跨基座同步成本 | 安全风险 | 综合可行性 | 主要约束 |
| --- | --- | --- | --- | --- | --- | --- |
| A-1/A-2 Uploads 模块与策略只读 | 高 | 低 | 低 | 低 | **高** | 复用 `publicGuards` + `system_config` 只读 |
| A-3/A-4 公开文件只读 | 高 | 低 | 低 | 中 | **高** | 必须新增 `*_public_*` 字段白名单 RPC，防止枚举私有文件 |
| B-1/B-4 配置目录与 Schema | 高 | 低 | 低 | 低 | **高** | 白名单过滤，不暴露 `secret` |
| C-1/C-2/C-3 内容只读查询 | 高 | 低~中 | 低 | 中 | **高** | 固定 `published` + `public` 行条件 |
| D-1/D-2 站点解析与清单 | 中 | 中 | 低 | 中 | **中** | 域名/来源校验，避免解析未发布构建 |
| A-6 动态文件模块配置 | 高 | 中~高 | **高** | 中~高 | **中** | `cbos.file.module` CHECK 约束改动、schema 与 migrations 同步、基座同步下发 |
| B-3 运行时配置项定义 | 中 | 低 | 中 | 中 | **中** | 须防止非目录键任意创建，校验 key 正则与唯一性 |
| C-4/C-6 搜索与评论写入 | 中 | 中 | 低 | 高 | **中** | 独立限流、敏感词与审核、幂等 |
| D-3 Webhook 发布 | 中 | 中 | 低 | 高 | **中** | 独立签名密钥与 CIDR，避免外部触发全站发布 |
| E-1 权限清单 | 中 | 低 | 低 | 低 | **高** | 仅返回当前身份可见项 |
| E-2/E-3/A-5/C-6/G-4 应用凭证写 | 高 | 高 | **高** | 高 | **低~中** | 新增表/RPC/角色权限码、令牌签名与轮换、集中限流 |
| F-1/F-2 健康检查与开放清单 | 中 | 低 | 低 | 低 | **高** | 清单必须与实际路由表一致，防止文档漂移 |
| G-1~G-3 业务模块模板 | 高 | 低（复用） | 无（业务项目内） | 低~中 | **高** | 遵守 CM-06~CM-12 与 `*_public_*` RPC 约定 |

### 6.1 Uploads 模块选项专项评估

| 维度 | 现状 | 阶段一（只读开放） | 阶段二（动态配置） |
| --- | --- | --- | --- |
| 模块枚举权威 | 4 处编译期常量 + DB CHECK | 仍为编译期常量，新增只读 API 下发 | `cbos.system_config`（`group='file_settings'`）+ RPC 白名单，DB CHECK 放宽为格式校验 |
| 上传策略权威 | `packages/contracts/content.ts:121-150` | 只读 API 下发，前后端仍共用常量 | 按 `module` 覆盖大小/MIME/扩展名上限，服务端 `upload-token` 与 `record` 均读 RPC 校验 |
| 前端改动 | `FilesPage.tsx:25` 写死数组 | 改为读 `POST /service/file/modules`（加载失败回落编译期常量仅作展示） | 完全由服务端目录驱动，移除硬编码标签表 |
| 数据库迁移 | 无 | 无 | **必须**新增 `migrations/` 并同步 `packages/database/schema/0024_files_domain.sql` |
| 兼容性影响 | — | 无破坏性 | `cbos.file.module` 约束放宽后，历史 4 值仍合法；需防止任意模块键污染，RPC 层强制目录存在且 `status=1` |
| 与现有规范冲突 | — | 无 | 与 `docs/media.md:36,73`「禁止运行时存储配置页/单一提供者」冲突，实施前须同步修订该文档 |

### 6.2 主要风险与缓解

| 风险 | 说明 | 缓解 |
| --- | --- | --- |
| 暴露面失控 | 新增公开端点未经清单审查即上线（WordPress 插件生态教训） | F-2 输出开放清单，CI 对新增 `publicGuards()` 路由强制评审与测试 |
| 字段/行越权 | 公开 RPC 复用管理 RPC 导致 `storagePath`/`md5`/`uploaderId` 或未发布内容泄露 | 独立 `*_public_*` RPC，显式构造返回 JSON；自动化测试断言敏感字段不存在 |
| 限流失真 | 计数存储故障被伪装成 429，掩盖根因 | 存储异常独立错误码与 info 级日志；全局吞吐上限高于单 IP 上限的启动自检（Directus 实践） |
| 基座同步冲突 | 基座仓与业务项目 `cloudfunctions/` 同名函数被 `cbf` 拒绝 | L2/L3 业务端点只放业务项目根 `cloudfunctions/<name>/`，基座只改公共守卫与只读端点 |
| 动态模块削弱 DB 约束 | 放宽 `cbos.file.module` CHECK 后写入脏模块键 | RPC 层强校验目录 + `status` + CAS `version`；`auditor` 孤儿清理与引用保护继续生效 |

---

## 7. 成熟案例与开源实践对照

| 实践来源 | 关键机制 | 本方案采纳点 |
| --- | --- | --- |
| **Strapi 5** | Content-Type Builder → 自动 REST/GraphQL；`createCoreRouter` 逐路由配 `only/except/auth/policies/middlewares`；`yarn strapi routes:list` 枚举暴露面；上传 `breakpoints`/provider/两层体积限制与私有签名 URL | 公开只读与写操作分端点声明；F-2 开放端点清单；A-1/A-2 声明式上传策略；体积限制分层 |
| **Directus** | Policy→Permission：`collection + action + permissions(行规则) + fields(字段白名单) + validation + presets`；限流在认证前、单 IP + 全局 + 注册独立 + 背压 + Redis 共享计数 | 公开只读三元组；独立 `*_public_*` RPC 做行与字段过滤；第 5.3 节分级限流与启动自检 |
| **Payload 3** | `access` 函数统一作用于 Local/REST/GraphQL，返回布尔或 `where` 约束；字段级 `read:false` 直接省略；`upload` 集合的 `imageSizes` + 可选请求时动态缩放；`/api/access` 权限自省 | 禁止 `read` 返回全放行布尔；E-1 权限清单；A-1 按模块下发策略并保留按需处理参数的后路 |
| **WordPress REST API** | `register_rest_route` 强制绑定 `permission_callback` + `args` schema；插件默认公开路由需逐个关闭；核心无 REST 限流需网关补足 | 新增路由必须声明守卫与 zod schema；F-2 清单化审查；网关与函数双层限流 |
| **Supabase** | PostgREST 反射表/视图/RPC；RLS 缺失即 `anon` 全公开的反面案例；`pgrst.db_pre_request` 做配额；Storage 桶级 `allowedMimeTypes`/`fileSizeLimit` 不超过全局上限 | 全表 RLS + 显式字段白名单；A-6 模块策略不得超过全局上传上限；L3 配额控制 |
| **CloudBase OPA / HTTP 网关** | 环境级 Rego 策略统一管控 HTTP API 与 HTTP 网关，支持资源/身份/IP/入口组合；`deny` 优先；HTTP 访问服务按路径分发 | 入口层 OPA + 云函数守卫双层防护；`deny` 文案不含敏感信息 |

---

## 8. 落地建议与实施路线

### 8.1 分阶段计划与验证方式

| 阶段 | 交付内容 | 涉及位置 | 验证方式 |
| --- | --- | --- | --- |
| **P0：只读开放与暴露面治理（已实施，无迁移）** | A-1、A-2、B-1、B-4、C-1 扩展、E-1、F-1、F-2；补齐 `auth` 限流与 `AUTH_ALLOWED_CIDRS`；`FILE_MODULES` 收敛至契约并由 Uploads 页读取开放目录；开放端点清单化 | `cloudfunctions/{service,options,content,auth,system}/routes/**`、`packages/contracts/**`、`apps/src/pages/Uploads/**` | 已通过：`__tests__/public-api.test.ts` 11 项用例、全量 49 文件 340 用例、lint 0 error（14 既有 warning）、typecheck、build、cloudbase:build/verify（7 函数失败 0） |
| **P1：配置驱动扩展（小迁移，基座同步）** | A-3、A-4、B-3、C-2、C-3；`file_settings` 配置目录与动态模块只读白名单；同步修订 `docs/media.md`、`docs/options.md` | `packages/database/{migrations,schema}/`、`cloudfunctions/{service,options,content}/`、`apps/src/pages/Uploads/FilesPage.tsx` | 迁移与 schema 一致性核对；CloudBase MCP 应用迁移、单测断言无 PII/私有路径泄露；`cloudbase:build/verify` |
| **P2：动态模块选项全开放** | A-6、A-5 前置条件；`cbos.file.module` CHECK 放宽 + RPC 白名单/CAS；上传策略按模块覆盖 | `packages/database/{migrations,schema}/0024`、`0025_files_rpc.sql`、`cloudfunctions/service/routes/{file.ts,fields.ts}`、`cloudfunctions/service/lib/media.ts` | 动态模块 CRUD 与非法键拒绝测试、Magic Bytes 回归、迁移一致性检查；业务项目执行 `base:sync` 后回归 |
| **P3：消费端凭证与业务模板** | E-2、E-3、`cbos.api_key` 与 `api_key_*` RPC、新增 `api:manage` 权限码；C-6、D-3、G-1~G-4；集中式限流计数与 OpenAPI/TS SDK 生成 | `packages/contracts/permission.ts`、`packages/database/`、`cloudfunctions/{auth,service,system}/`、`docs/guide-custom-module.md` | 权限矩阵单测、令牌轮换/吊销测试、幂等与配额测试、端到端联调 |

### 8.2 关键实施约束

1. **基座与业务项目边界**：P0~P2 属于基座公共能力，改动后须通过 `base:sync` 下发到业务项目；P3 中 E-2/E-3 与 G 组属于业务开放能力，应落在业务项目根 `cloudfunctions/` 与 `modules/`，避免基座承载业务凭证体系。
2. **同步更新 schema 与 migrations**：任何数据库约束/表/RPC 改动必须同时更新 `packages/database/schema/` 与 `packages/database/migrations/`，迁移文件名全局唯一，避免全新建库与增量迁移分叉。
3. **文档同批同步**：新增端点须同步 `docs/authentication.md`、`docs/options.md`、`docs/media.md`、`docs/index.md` 与对应模块 `README.md`（开源标准 11 章）；文档与代码冲突以代码为准并在同批修正。
4. **测试与质量门禁**：每个公开端点至少覆盖「正常请求、缺参/非法参、越权/敏感字段、限流/异常」四类用例；提交前执行 `pnpm run lint`、`pnpm run typecheck`、`pnpm run test`、`pnpm run build`、`pnpm run cloudbase:build`、`pnpm run cloudbase:verify`。
5. **安全设计说明**：P2/P3 涉及权限与写操作时须附【安全设计说明】，并通过提交前安全自检表（参数校验、幂等、敏感信息脱敏、限流与超时、IDOR/RLS 校验）。

---

## 9. 验收核对清单与开放问题

### 9.1 验收核对清单

- [x] 本期 8 个开放端点均具备显式公开守卫与字段白名单，且不返回 `secret`/`storagePath`/`md5`/`uploaderId` 等内部字段。
- [x] 所有开放端点均出现在 `PUBLIC_API_ENDPOINTS` 并经 F-2 下发，测试校验清单与路由表一致。
- [x] `tenantId` 全部由服务端身份推导，请求体不含 `tenantId`；公开端点使用固定 `DEFAULT_TENANT_ID`。
- [x] `auth` 具备来源白名单与基础限流，`system` 公开端点具备独立限流；429 文案与 V4 包络一致。
- [x] `pnpm run lint`、`typecheck`、`test`、`build`、`cloudbase:build`、`cloudbase:verify` 全部通过；新增公开端点有专项异常用例。
- [ ] 后续阶段（P1~P3）涉及 L3 写端点时补齐 `Idempotency-Key`/`clientRequestId`、配额与集中式限流计数。
- [ ] 后续阶段若实施 A-6，需同步更新 `packages/database/schema/` 与 `migrations/`，并修订 `docs/media.md` 的「禁止运行时存储配置页」条款。

### 9.2 已确认口径与后续升级条件

1. **第三方开放平台**：本期不纳入 E-2/E-3 应用凭证与 P3 凭证部分；若将来面向合作方开放，由业务项目根 `cloudfunctions/<name>/` 实现凭证体系，基座只提供公共守卫与 CM-12 契约。
2. **Uploads 模块选项**：本期仅只读下发 A-1/A-2，保留 `cbos.file.module` CHECK 与 Magic Bytes 静态白名单；只有当出现「同一套部署、多业务线各自动态增删分类且不能重新部署」时，才启动 A-6 的约束放宽与 schema/migrations 同步。
3. **后续阶段候选**：A-3/A-4、B-3、C-2~C-6、D-1~D-3、G-1~G-4 按业务需求另行排期；涉及公开查询的须先新增 `*_public_*` 字段白名单 RPC 与越权测试。
