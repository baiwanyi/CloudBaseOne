# 媒体库与云存储复用方案（Media & Storage）

| 元数据 | 值 |
|---|---|
| 状态 | 已实施 |
| 版本 | 2.1.0 |
| 日期 | 2026-12-24 |
| 范围 | `packages/contracts/`、`packages/shared-utils/`、`packages/components/`、`cloudfunctions/{content,auditor}/`、`apps/src/{services,hooks,utils}/`、`apps/src/pages/Content/`、`apps/vite.config.ts`、`packages/database/schema/`、`packages/database/migrations/`、`__tests__/` |
| 事实来源 | 现状条款以生效代码为准并标注代码依据；目标条款为待实施契约 |
| 复用来源 | `e:/Revisions/webianone`（云存储网关预签名链路）、`e:/Revisions/shop.dev`（上传安全校验与 `FileRelationService`）、`e:/Revisions/shop.wxamp`（`syncFileRelations` 与富文本 URL 提取） |

> 文中「必须 / 禁止 / 应当 / 可以」按 RFC 2119 语义解释；涉及现状的条款后以 `（依据：<代码位置>）` 标注。

---

## 1. 项目概述

### 1.1 背景与目标

`CloudbaseOne` 已按本方案完成媒体库与云存储能力整合：上传链路改为「服务端 presign → 客户端直传 → 服务端 confirm」，统一 5 类图片、3 类视频与 PDF/OLE/OOXML 文档白名单、10MB 上限与魔数/ZIP 目录/文件尾核验；媒体库与选择器共用 `@apps/hooks` 与 `@packages/components` 对外接口；媒体链接改为 `VITE_FILE_DOMAIN` 长期 CDN 链接，管理端预览可二次签发短期链接；`cbos.posts` 触发器维护 `cbos.upload_relations` 并提供删除保护；`uploaded_by` 由会话注入且内容寻址冲突保留首次上传者；`auditor` 挂载孤儿对象清理。

平台侧仍需手工完成：配置 `VITE_FILE_DOMAIN` 可信 CDN 域名、桶权限（公有读私有写、禁止列举、`fileSizeLimit: '10MB'`）、CDN 带宽限速，并应用 `0012_upload_relation.sql` 与 `0013_media_rpc.sql` 迁移。

### 1.2 关键设计决策

| 决策项 | 结论 | 理由 |
|---|---|---|
| 上传链路 | 必须采用「服务端 presign → 客户端直传 → 服务端 confirm」，并移除 `mediaRegister` | 服务端是 `fileKey`、大小、MIME、魔数与上传者的唯一权威；禁止并行保留两套上传入口 |
| 文件类型与安全 | 全局静态白名单（5 类图片 + 3 类视频 + PDF/DOC/DOCX/XLS/XLSX/PPT/PPTX）+ 模块策略仅可在全局内收紧（`cbos.file_module.policy` 的 `allowedMimes`/`allowedExtensions` 与 `max_bytes`）+ 魔数/ZIP 目录/文件尾权威校验 + 服务端推导扩展名；禁止 SVG、HTML、脚本与可执行文件 | 客户端 `Content-Type` 与扩展名可伪造；PDF 校验 `%PDF-` 头与 `%%EOF` 尾，OLE 校验文档族魔数，OOXML 校验 `PK\x03\x04` 头并解析 ZIP 中央目录核对 `[Content_Types].xml` 与 `word/`、`xl/`、`ppt/` 主文档；SVG/HTML 不进入白名单；模块策略不得放宽全局类型与 10MB 上限 |
| 访问隔离与防盗链 | 云存储桶（`MEDIA_STORAGE_BUCKET`，默认 `cbos`）采用「公有读私有写 + 禁止列举 + CDN 带宽限速」，**不启用 Referer 白名单**；管理端预览二次签发短期签名 URL | 框架 `DEFAULT_SECURITY_HEADERS['Referrer-Policy'] = 'no-referrer'`（依据：`cloudfunctionone/packages/runtime/src/middleware/http/response.ts:13-20`、`cloudfunctions/content/index.ts:29`）与 Referer 白名单互斥，且 Referer 可伪造、空 Referer 无法兼顾；正文媒体本身为公开资产，防盗链目标收敛为防枚举与防带宽盗刷 |
| 媒体访问 URL | 必须采用 `VITE_FILE_DOMAIN` 拼接的长期 CDN 链接，移除列表逐条短期签名 | 短期链接写入正文后失效并使文章破图；逐条签发在列表场景产生 N+1 请求 |
| 文件使用关联 | 必须且仅与 `cbos.posts` 表联动：`cbos.upload_relations` 外键指向 `cbos.posts(id)`，由 `cbos.posts` 触发器在数据库事务内自动同步与级联清理，按 `fileKey` 精确匹配 | 参考 `e:/Revisions/shop.dev` 与 `e:/Revisions/shop.wxamp` 的关系表范式，同步权威下沉到 PG 层，使直接写库、RPC 写入与云函数写入均保持一致；不引入 `cbos.postmeta` 或其它表的关联分支 |
| 上传者关联 | 必须把上传用户 ID 写入 `cbos.uploads.uploaded_by`，由服务端从会话 `ctx.scope.uid` 注入并在 `MediaItem.uploadedBy` 透出；同一内容寻址文件保留首次上传者 | 表单已有该列与入参（依据：`packages/database/schema/0002_content_domain.sql`、`packages/database/schema/0005_content_rpc.sql`）；上传者归属与使用关联属于两个独立维度，禁止混用 |
| 对外形态 | 项目内前端模块导出（Hook/Service 走 `@apps/hooks`、`@apps/services`，组件走 `@packages/components`）；底层复用 `/content/admin/media/*` | 消费方在同一 React 应用内，复用既有 CloudBase Auth Bearer 身份 + 权限码鉴权 |
| 编辑器入口 | 在图片选择弹窗内提供上传并直接选中；禁止改动 `RichTextEditor` 的 `onRequestImage` 契约 | 复用已有解耦点；「上传新图」与「从媒体库选」合并为单一入口 |
| 提供者模型 | 仅保留 CloudBase 云存储单一提供者；禁止引入 COS/OSS SDK 与运行时存储配置页 | 底座后端统一为 CloudBase，密钥服务端化 |

### 1.3 术语表

| 术语 | 含义 |
|---|---|
| `fileKey` | 云存储桶内对象相对路径，由服务端生成并校验归属前缀，是引用匹配的稳定锚点 |
| presign / confirm | 服务端签发短期上传凭据；直传完成后由服务端核验对象并登记数据库记录 |
| 魔数校验 | 读取对象前 32 字节的文件头签名，判定真实 MIME，与声明类型比对，阻断扩展名伪装 |
| 短期签名 URL | 服务端对对象签发的限时访问链接（≤900 秒），用于管理端预览与临时分享 |
| 长期链接 | `VITE_FILE_DOMAIN + '/' + MEDIA_STORAGE_BUCKET + '/' + fileKey` 构成的稳定 CDN 公开访问 URL（桶名段不可省略） |
| 使用关联 | `cbos.upload_relations` 记录「哪个 `cbos.posts` 内容正在使用哪个媒体」，由 `cbos.posts` 触发器维护 |
| 上传者关联 | `cbos.uploads.uploaded_by` 记录「哪个用户上传了该媒体」，由服务端会话注入 |
| posts 联动 | `cbos.upload_relations.ref_id → cbos.posts(id) ON DELETE CASCADE`，由 `cbos.posts` 触发器自动维护正文图片引用关系 |
| 引用方（refType / refId） | 内容记录类型（与 `cbos.posts.post_type` 一致）与 `cbos.posts.id` |
| 全量同步 | 触发器对同一引用方先清空旧关系，再按最新正文 `fileKey` 精确匹配已登记媒体并批量写入 |
| V4 包络 | 统一响应 `{code?, message?, result?, requestId}`，成功含 `result`，失败含 `code`/`message` |

---

## 2. 复用边界

### 2.1 复用矩阵

| 能力 | 来源 | 决策 | 落地点 |
|---|---|---|---|
| 对象路径校验、归属前缀、批量删除、孤儿清理 | `cloudsdkone/modules/storage/{bucket-service,path}.ts` | 直接复用 | `cloudfunctions/content/lib/storage.ts` |
| 路径/MIME/扩展名/大小/签名有效期策略校验 | `cloudsdkone/adapters/storage.ts`（`validateUploadPolicy`、`validatePresignExpiry`） | 直接复用，禁止重复实现 | `cloudfunctions/content/routes/media.ts` |
| presign → 直传 → confirm 契约与对象核验 | `e:/Revisions/webianone/cloudbase/sdk/modules/storage/CloudBaseStorageProvider.ts`、`content/file/file.service.ts` | 契约与流程复用，按 V4 + PG RPC 重做 | `cloudfunctions/content/routes/media.ts` |
| 魔数检测与文件名消毒 | `e:/Revisions/shop.dev/backend/src/modules/file/utils/{magic-bytes,sanitize}.ts` | 提炼纯函数，去除 NestJS/Prisma 耦合；白名单与大小策略交由 `cloudsdkone` 复用 | `packages/shared-utils/` |
| 上传者 ID 写入与按上传者溯源 | `e:/Revisions/shop.dev/backend/src/modules/file/file.service.ts`、`e:/Revisions/webianone/cloudbase/cloudfunctions/modules/content/file/file.service.ts` | 复用「服务端注入 `uploaderId` / `uid`」范式，改为 `ctx.scope.uid` 写入 `cbos.uploads.uploaded_by` | `cloudfunctions/content/routes/media.ts`、`cloudfunctions/content/lib/rpc.ts` |
| 上传专属限流 | `e:/Revisions/webianone/cloudbase/middleware/middleware-chain.ts` | 设计复用，以 `createRateGuard` 按 UID 与 IP 限流 | `cloudfunctions/content/routes/shared.ts` |
| 引用关系数据模型与全量同步语义 | `e:/Revisions/shop.dev/backend/src/modules/file/file-relation.service.ts`、`e:/Revisions/shop.wxamp/cloudbase/common/services/file-relation.ts` | 关系表范式复用，同步权威下沉至 `cbos.posts` 触发器，查询/保护由 PG RPC 暴露 | `packages/database/schema/0002_content_domain.sql`、`packages/database/schema/0005_content_rpc.sql`、`cloudfunctions/content/lib/rpc.ts` |
| 富文本图片 URL 提取 | `e:/Revisions/shop.wxamp/cloudbase/common/utils/extract-image-urls.ts` | 提取规则复用（http/https、去重、上限 200），在 PG 触发器函数中实现唯一权威版本 | `packages/database/schema/0005_content_rpc.sql` |

### 2.2 明确排除

禁止复用以下模块：`cos.provider.ts`、`oss.provider.ts`、`storage-config.service.ts`、`storage-config.dto.ts`、`StorageDashboardCard.tsx`、`SystemOptionsPresets` 的 `storage` 分组。原因：环境无 OSS 需求，且长期密钥落配置表、Redis 版本号缓存存在失效缺陷，与「密钥服务端化、不额外加兼容层」原则冲突。

参考代码中的 `try/catch` 静默容错、应用层两步非事务写入与按 `url` 字符串反查正文的兜底逻辑同样禁止照搬：关联同步必须在 `cbos.posts` 所在事务内由触发器完成，失败直接回滚写入。参考代码对未知类型回落到 `application/pdf` 或 `application/octet-stream` 的做法仍禁止；PDF/Office 仅在严格魔数、ZIP 目录与文件尾核验通过且声明类型与路径扩展名一致时允许。

文件归属模块目录（`cbos.file_module` 与 `file_module_*` RPC）支持运行时启停与扩展，模块可声明 `policy` 在全局媒体 MIME/扩展名白名单与 10MB 上限内收紧类型与大小，并在 `file_record` RPC 与云函数侧双重校验；媒体魔数校验、全局上限、存储提供者与密钥仍保持静态服务端配置，不引入运行时存储适配器配置页，也不允许模块策略放宽全局约束。

---

## 3. 总体架构

### 3.1 分层结构

```mermaid
flowchart TB
    subgraph Client["前端（@apps/* / @packages/components）"]
        PAGE["apps/src/pages/Media/MediaPage.tsx"]
        EDITOR["apps/src/pages/Content/index.tsx<br/>RichTextEditor（onRequestImage）"]
        PICKER["MediaPickerDialog / useMediaPicker"]
        HOOKS["useMediaAdmin / useMediaUpload<br/>L1 前置预检"]
        SVC["contentAdminService.media*"]
        URL["getMediaUrl(fileKey) → VITE_FILE_DOMAIN CDN"]
    end
    subgraph Gateway["CloudBase 网关 /api/content/admin/*"]
        ROUTES["routes/{media,fields,shared}.ts<br/>adminGuards + 限流 + ctx.scope.uid<br/>L2 presign 授权 / L3 confirm 魔数核验"]
        STORAGE["lib/storage.ts → BucketStorageService"]
        RPC["lib/rpc.ts → content_media_* / content_upload_relation_list"]
    end
    subgraph Data["数据层（PostgreSQL 事务内联动）"]
        POSTS["cbos.posts"]
        TRIGGER["AFTER INSERT OR UPDATE 触发器<br/>正文 URL 提取"]
        REL[("cbos.upload_relations<br/>ref_id → cbos.posts(id) CASCADE")]
        UPLOADS[("cbos.uploads<br/>uploaded_by → 用户 UID")]
        CDN["CDN 域名<br/>带宽限速 + 禁止列举"]
        COS[("CloudBase 云存储桶（默认 cbos）<br/>公有读私有写 + nosniff")]
    end
    PAGE --> HOOKS
    EDITOR --> PICKER --> HOOKS
    HOOKS --> SVC --> ROUTES
    ROUTES --> STORAGE --> COS
    ROUTES --> RPC --> POSTS
    ROUTES -->|"会话 uid 注入"| RPC --> UPLOADS
    POSTS -->|"触发器同步"| TRIGGER --> REL
    UPLOADS -->|"fileKey 精确匹配"| REL
    POSTS -->|"DELETE 级联"| REL
    PICKER --> URL --> CDN --> COS
    PAGE --> URL
```

### 3.2 对外接口契约

```ts
// @apps/hooks
useMediaPicker(): { requestImage: () => Promise<string | null>; dialog: ReactElement }
useMediaUpload(options?: MediaUploadOptions): {
    upload: (file: File, overrides?: MediaUploadOptions) => Promise<MediaItem | null>
    isUploading: boolean
}
useMediaAdmin(mimeType?: string): {
    items: MediaItem[]
    isLoading: boolean
    error: string | null
    refresh: () => void
    upload: (file: File, options?: MediaUploadOptions) => Promise<MutationResult>
    rename: (id: number, title: string) => Promise<MutationResult>
    remove: (id: number) => Promise<MutationResult>
    relations: (id: number) => Promise<UploadRelationRef[]>
}

// @apps/services
contentAdminService.mediaPresign(input: MediaPresignInput): Promise<MediaPresignResult>
contentAdminService.mediaConfirm(input: MediaConfirmInput): Promise<MediaItem>
contentAdminService.mediaSign(id: number, expiresInSeconds?: number): Promise<{ url: string; expiresIn: number }>
contentAdminService.mediaList(limit?: number, offset?: number, mimeType?: string, uploadedBy?: string): Promise<MediaListResult>
contentAdminService.mediaGet(id: number): Promise<{ item: MediaItem }>
contentAdminService.mediaRelations(id: number): Promise<{ items: UploadRelationRef[] }>
contentAdminService.mediaUpdate(id: number, title: string): Promise<{ id: number }>
contentAdminService.mediaRemove(id: number): Promise<{ id: number }>
```

- Hook 与服务统一由 `@apps/hooks`、`@apps/services` 出口导出（依据：`apps/src/hooks/index.ts`、`apps/src/services/index.ts`）。
- `MediaPickerDialog` 已提升到 `packages/components/MediaPickerDialog.tsx`，同时支持上传与列表选择，回传 `MediaItem.url`（依据：`apps/src/hooks/useMediaPicker.ts`）。
- `apps/src/pages/Content/index.tsx` 已以 `const { requestImage, dialog } = useMediaPicker()` 替换原有弹窗桥接样板；`RichTextEditor.onRequestImage` 契约不变。
- 内容写入与删除的关联同步由 `cbos.posts` 触发器与外键级联完成，云函数 `routes/admin.ts`、`routes/menu.ts` 不新增同步调用；上传者 ID 由 `routes/media.ts` 从会话注入。

---

## 4. 核心流程

### 4.1 上传与登记

```mermaid
sequenceDiagram
    participant U as 用户
    participant H as useMediaUpload / L1
    participant P as /content/admin/media/presign / L2
    participant C as 云存储桶（MEDIA_STORAGE_BUCKET）
    participant F as /content/admin/media/confirm / L3
    participant D as cbos.uploads
    U->>H: 选择文件
    H->>H: 校验大小、扩展名、前 32 字节魔数
    H->>P: { fileName, md5, mimeType, sizeBytes }
    P->>P: Bearer 身份鉴权 + md5 格式 + validateUploadPolicy<br/>assertPathInPrefix + 绑定 fileKey/Content-Type/≤900 秒
    P-->>H: { fileKey, signedUrl, token, ext, ... }
    H->>C: uploadToSignedUrl(fileKey, token, file)
    H->>F: { fileKey, originalName, sizeBytes, mimeType, width, height }
    F->>C: info(fileKey) + download 前 32 字节与尾 64 字节
    F->>F: 真实类型必须在白名单且与 ext 一致<br/>实际大小 0 < size <= 10MB 且与上报一致
    F->>D: content_media_register（url = 长期链接，uploaded_by = ctx.scope.uid）
    F-->>H: MediaItem（含 uploadedBy）
```

上传者关联与路径安全规则：

- `presign` 与 `confirm` 均经 `adminGuards` 鉴权，服务端从 `ctx.scope.uid` 取得上传者 UID；`confirm` 调用 `content_media_register` 时以 `p_uploaded_by = ctx.scope.uid` 传入（现状已采用该口径，依据：`cloudfunctions/content/routes/media.ts:71`）。
- 管理端上传必须写入 `uploaded_by`；若会话中无 `uid`，`confirm` 必须拒绝登记，禁止以空串或匿名值落库。
- `content_media_register` 的 `ON CONFLICT (tenant_id, file_key) DO UPDATE` 必须**保留首次 `uploaded_by`**，不覆盖为后上传者 UID，避免内容寻址去重导致归属失真。
- 请求体中的 `uploadedBy` / `uid` 字段一律忽略，服务端会话是唯一权威；`MediaRegisterInput` 不包含上传者字段。
- `presign` 必须校验 `md5` 匹配 `/^[0-9a-f]{32}$/`，并对生成的 `fileKey` 执行 `assertObjectPath` 与 `assertPathInPrefix`（依据：`cloudsdkone/modules/storage/path.ts`），阻断路径穿越。
- `fileKey` 的扩展名在 `presign` 阶段由声明 `mimeType` 经白名单映射生成候选值；`confirm` 阶段以魔数识别结果为准，与候选扩展名不一致即拒绝并删除云对象，禁止把客户端扩展名写入对象路径。

### 4.1.1 上传 options 参数

上传链路为「客户端 MD5 + L1 魔数预检 → `POST /content/admin/media/presign` → `uploadToSignedUrl` 直传 → `POST /content/admin/media/confirm` 核验登记」（依据：`apps/src/hooks/useMediaUpload.ts`、`cloudfunctions/content/routes/media.ts`）。`useMediaAdmin.upload(file, options?)` 与 `useMediaUpload(options?)` 支持通过可选 `options` 传入上传配置，仅允许在服务端策略内收窄：

| 配置项 | 类型 | 默认值 | 生效行为 |
|---|---|---|---|
| `maxSizeBytes` | `number` | `10 * 1024 * 1024`（10MB） | 上传前校验 `file.size`；小于默认值时生效，大于默认值时钳制为 10MB，非正数或非有限数值直接拒绝 |
| `allowedMimeTypes` | `readonly string[]` | `ALLOWED_IMAGE_MIMES`（5 类图片） | 传入值须为白名单子集，不得放宽；按去参数、转小写的归一化 MIME 校验 `file.type` 与 `contentType` |
| `contentType` | `string` | `file.type` | 覆盖声明类型，须命中 `allowedMimeTypes` 且与魔数判定结果一致 |
| `title` | `string` | `file.name` | 经 `sanitizeFileName` 消毒后覆盖登记标题，最长 200 字符 |
| `upsert` | `boolean` | `false` | 为 `true` 时向 `uploadToSignedUrl` 透传 `upsert: true`，允许覆盖同名对象 |

关键约束：

- `fileKey` 由服务端按 `${tenantId}/${YYYYMM}/${md5}.${ext}` 生成并绑定 `Content-Type`，`options` 不接受 `bucket` / `region` / 对象前缀 / 密钥覆盖（依据：`packages/contracts/content.ts`、`cloudfunctions/content/routes/media.ts`）。
- `options` 仅作客户端 L1 前置预检，不替代 §4.5 的 L2/L3 服务端权威校验；`resolveMediaUploadOptions` 为纯函数，由 `__tests__/use-media-admin.test.ts` 覆盖默认值、收窄规则与非法参数场景。
- 校验失败时 `useMediaAdmin.upload` 返回 `{ ok: false, error }`，`useMediaUpload.upload` 记录 info 级摘要并返回 `null`，均不触发云存储上传与登记。

使用示例：

```ts
/**
 * 媒体上传示例：默认上传与收窄配置。
 * 复用约定：经 @apps/hooks 的 useMediaAdmin.upload 完成 presign/直传/confirm。
 * 关键约束：options 仅收窄上限与类型，不覆盖服务端生成的对象路径。
 */
'use client'

import { useMediaAdmin } from '@apps/hooks'

const { upload } = useMediaAdmin()

// 1. 默认调用：10MB 上限、5 类图片白名单、原文件名
await upload(file)

// 2. 收窄配置：头像场景仅允许 2MB 以内的 PNG/JPEG 并自定义标题
await upload(file, {
    maxSizeBytes: 2 * 1024 * 1024,
    allowedMimeTypes: ['image/png', 'image/jpeg'],
    title: '用户头像',
    upsert: false,
})
```

### 4.1.2 图片浏览时的基础处理参数

CloudBase 云存储「图片基础处理」默认开启，通过访问 URL 追加 `imageMogr2` 参数实时处理，不修改原图，结果由 CDN 缓存（数据万象按量计费）。对应 15 项公开配置在 option 配置中心的 `image_settings`（图片设置）分组声明（键名、类型、默认值、范围与生效行为见 [`options.md`](./options.md) §5.5、§8.4），与上传 options 相互独立。

- 应用位置：`apps/src/pages/Media/MediaPage.tsx` 与 `packages/components/MediaPickerDialog.tsx` 的图片浏览，`@apps/hooks` 的 `useImageProcess` 读取公开配置后对 `item.url` 追加处理参数（已有 `?` 用 `&`，否则 `?`），仅对 `image/*` 生效。
- 参数构建：`apps/src/utils/image-process.ts` 按「缩放 → 裁剪 → 旋转 → 格式 → 质量 → 模糊 → 锐化」顺序生成单个 `imageMogr2/...` 查询参数，所有数值经严格整数与范围校验、枚举限定白名单，非法值忽略对应操作，禁止拼接配置原文。
- 默认全部关闭；图片链接由 `getMediaUrl(fileKey)` 按 `VITE_FILE_DOMAIN` 生成长期 CDN 地址，`apps/vite.config.ts` 的 CSP `img-src` 仅放行合法域名。

### 4.2 与 `cbos.posts` 表的联动同步

```mermaid
flowchart LR
    A["写入 cbos.posts（含 content）<br/>content_admin_upsert / content_menu_upsert<br/>或直接 SQL 写入"] --> B["cbos.posts AFTER INSERT OR UPDATE 触发器"]
    B --> C["提取 content 中的图片 URL"]
    C --> D["剥离域名取 fileKey"]
    D --> E["content_upload_relation_sync"]
    E --> F["清空该 (tenant_id, ref_type, ref_id) 旧关系"]
    E --> G["按 fileKey 精确匹配 cbos.uploads.file_key"]
    G --> H["写入 cbos.upload_relations"]
    I["DELETE cbos.posts"] --> J["外键 ref_id → cbos.posts(id) ON DELETE CASCADE"]
    J --> K["自动清理该内容全部引用关系"]
```

联动规则：

- **单表绑定**：`cbos.upload_relations.ref_id` 外键指向 `cbos.posts(id) ON DELETE CASCADE`，`upload_id` 外键指向 `cbos.uploads(id) ON DELETE CASCADE`；`ref_type` 与 `cbos.posts.post_type` 一致（`post` / `page` / `revision` / `menu`）。文章、页面、修订与菜单项均存于 `cbos.posts`（依据：`packages/database/schema/0002_content_domain.sql`、`packages/database/schema/0005_content_rpc.sql`），因此删除任意内容行时关系由数据库自动级联清理，无需应用层补偿。
- **正文触发器**：`cbos.posts` 上建立 `AFTER INSERT OR UPDATE OF content, post_type` 行级触发器，调用 `SECURITY DEFINER` 函数从 `NEW.content` 提取 `<img src="...">` 与 `![alt](...)` URL，仅放行 `http/https`，去重且上限 200；从 URL 路径中剥离域名得到 `fileKey`，按 `cbos.uploads.file_key` 精确匹配后调用 `content_upload_relation_sync(NEW.tenant_id, NEW.post_type, NEW.id, fileKeys)`。以 `fileKey` 而非完整 `url` 为锚点，使 CDN 域名变更不影响关联。
- **事务一致性**：触发器与 `cbos.posts` 写入处于同一事务；同步异常直接导致内容写入失败并回滚，禁止静默吞错。
- **范围边界**：关联只面向 `cbos.posts.content` 中的图片；`cbos.postmeta` 及其它表不建立关联分支，菜单 `icon` 等非正文图片字段不纳入关系表。`content_menu_upsert` 仅在 `cbos.posts.content` 实际含图片时触发同步。
- **唯一权威**：URL 提取与关系同步仅在 `cbos.posts` 触发器内实现，禁止在云函数层重复实现第二套同步逻辑。

### 4.3 删除保护与关联查询

```mermaid
flowchart LR
    A["media/delete"] --> B["content_media_get(tenantId, id)"]
    B --> C["content_upload_relation_list(tenantId, uploadId)"]
    C -->|存在引用| D["409 MEDIA_IN_USE + 返回引用明细"]
    C -->|无引用| E["content_media_delete"]
    E --> F["BucketStorageService.remove([fileKey])"]
    F -->|失败| G["info 级错误摘要 + 孤儿对象清理任务处理"]
```

`content_upload_relation_list` 返回 `UploadRelationRef` 时关联 `cbos.posts`，附带 `postTitle` 与 `postSlug`，供媒体页展示「被哪些内容引用」；删除端点的保护检查与查询共用同一 RPC。删除顺序为「先删数据库记录，再删云对象」：数据库记录删除后外键级联清理关系表；云对象删除失败时输出 `info` 级结构化错误摘要，由 §4.6 的孤儿对象清理任务按 `cbos.uploads.file_key` 对照桶内对象处理，避免数据库残留指向已删对象的记录。`uploaded_by` 仅标识上传者，不替代 `cbos.upload_relations` 的使用关联；删除保护仍以关系表为准，权限由 `CONTENT_UPDATE` 统一控制。

### 4.4 编辑器插图

`RichTextEditor.handleImage` 调用 `onRequestImage()`（依据：`apps/src/pages/Content/components/RichTextEditor.tsx:83-90`）→ `useMediaPicker` 打开统一弹窗 → 用户上传新图或选择已有图片 → 回传长期 URL → `setImage({ src })` 插入正文 → 保存内容写入 `cbos.posts.content` 时由 §4.2 触发器自动建立引用关系。上传动作经 §4.1 写入 `uploaded_by`。

### 4.5 文件类型设置与纵深防御

**类型白名单**（静态策略常量，前后端共用，不做运行时配置页）：

| 允许 MIME | 扩展名 | 魔数特征 |
|---|---|---|
| `image/jpeg` | `.jpg` | `FF D8 FF` |
| `image/png` | `.png` | `89 50 4E 47 0D 0A 1A 0A` |
| `image/gif` | `.gif` | `47 49 46 38` |
| `image/bmp` | `.bmp` | `42 4D` |
| `image/webp` | `.webp` | `RIFF` + 第 8~11 字节 `WEBP` |

上限：`MAX_UPLOAD_BYTES = 10 * 1024 * 1024`（10MB），`MAX_PRESIGN_EXPIRY = 900` 秒，`MAGIC_CHECK_LENGTH = 32` 字节，`TAIL_CHECK_LENGTH = 64` 字节。明确禁止 `image/svg+xml`、`text/html`、`application/javascript`、`application/octet-stream` 及一切脚本、可执行文件与未知压缩包；PDF 与 OLE/OOXML Office 文档仅在魔数、ZIP 目录（`[Content_Types].xml` 与 `word/`/`xl/`/`ppt/`）及文件尾核验通过后允许，禁止按扩展名默认回落。

五层防线（任一层失败即拒绝，不进入下一层）：

| 层级 | 位置 | 校验内容 | 安全定位 |
|---|---|---|---|
| L1 前置预检 | `useMediaUpload`、`MediaPickerDialog` | 文件大小、扩展名与 `accept`、前 32 字节魔数快速判定 | 仅改善交互体验，不作为安全边界 |
| L2 签发授权 | `presign` | `md5` 格式、`sizeBytes ≤ 10MB`、`validateUploadPolicy`、`assertPathInPrefix(tenantId)`、凭据绑定 `fileKey` + `Content-Type` + ≤900 秒有效期 | 阻止客户端申请任意路径、任意类型或超大体积的上传凭据 |
| L3 服务端权威核验 | `confirm` | `info(fileKey)` 核验 `0 < size <= 10MB` 且与上报一致；经 `download(fileKey, { ... })` 读取前 32 字节与尾 64 字节，魔数判定真实类型并与候选扩展名一致，文件尾完整性（JPEG `FF D9`、PNG `IEND`、GIF `3B`、WebP RIFF 长度）；文件名消毒用于 `title` | 唯一可信防线；核验失败立即删除云对象并返回 `MEDIA_VERIFY_FAILED` 或 `MEDIA_TYPE_UNSUPPORTED` |
| L4 存储与分发 | 云存储桶（默认 `cbos`）/ CDN | 公有读私有写、禁止列举、桶级 `fileSizeLimit`；设置 `Content-Type`、`Content-Disposition: inline`、`X-Content-Type-Options: nosniff`；CDN 带宽限速；静态对象存储不执行服务端代码 | 防枚举与防脚本解释执行；私有文件不得存入默认桶 |
| L5 展示与正文 | 前端渲染 | 图片 URL 仅允许 `VITE_FILE_DOMAIN` 域名或白名单；阻断 `javascript:` / `data:`；不渲染 SVG；正文 HTML 经净化后再渲染 | 阻断存储型 XSS 与外链恶意载荷 |

对象路径由服务端生成：`${tenantId}/${YYYYMM}/${md5}.${ext}`，其中 `md5` 必须匹配 `/^[0-9a-f]{32}$/`，`ext` 在 `presign` 由白名单映射生成候选值并在 `confirm` 由魔数校验确认；禁止使用客户端文件名扩展名。文件名经 `sanitizeFileName` 消毒后仅作为展示 `title`，不参与对象路径。`assertObjectPath` 拒绝空路径、首尾斜杠、反斜杠、`.`/`..` 段、控制字符与多重编码穿越。

### 4.6 上传安全与访问隔离

**上传凭据与越权防护**：

- `presign` 与 `confirm` 均经 `adminGuards`（来源、JSON、IP 限流、Bearer 身份、权限码 `content:update`、租户解析），并叠加 `20 req / 60s` 上传专属配额（按 UID 与 IP 维度，参考 `e:/Revisions/webianone` 的中间件限流），防止刷接口与账单消耗。
- `presign` 入参必须携带 `sizeBytes`，未超 `MAX_UPLOAD_BYTES` 才签发；桶级同步配置 `fileSizeLimit: '10MB'`，限制云存储侧单对象上限，避免 confirm 前的大文件带宽消耗。
- 上传凭据与 `tenantId` 前缀、`fileKey`、白名单 `Content-Type`、≤900 秒有效期绑定，不可跨用户、跨租户或跨路径复用；`confirm` 按服务端会话校验 `ctx.scope.uid` 与实际登记对象，禁止客户端指定上传者。
- 内容寻址按 `md5` 去重，同一 `fileKey` 的重复 `confirm` 幂等更新元数据但保留首次上传者；`confirm` 核验失败立即删除云对象，避免孤儿文件堆积；由 `cloudfunctions/auditor/` 定时函数按 `cbos.uploads.file_key` 对照桶内对象执行 `BucketStorageService.cleanupOrphans({ prefix: tenantId, isReferenced })` 清理未登记对象（异常直接上抛，不静默吞掉）。
- 网关沿用 `DEFAULT_SECURITY_HEADERS`（CSP、HSTS、`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`），**不覆盖整套安全头**，避免与框架基线冲突。

**访问隔离与防盗链规则**：

| 访问场景 | 访问方式 | 隔离与防护手段 |
|---|---|---|
| 公开正文图片 | `VITE_FILE_DOMAIN + '/' + MEDIA_STORAGE_BUCKET + '/' + fileKey`（CDN 长期链接） | 公有读私有写桶 + 禁止列举 + CDN 带宽限速与并发限制；对象路径含 `tenantId` 与 `md5`，不可猜测；`X-Content-Type-Options: nosniff` |
| 管理端预览 / 编辑 | `/content/admin/media/sign` 签发 `createSignedUrl(fileKey, ≤900s)` | 签发前经 Bearer 身份与 `content:read` 权限码鉴权；签名绑定 `fileKey` 与有效期，过期失效；禁止写入正文 |
| 直接枚举桶对象 | 拒绝 | 桶禁止公有列举，服务端 `listPaths` 仅限管理鉴权调用 |
| 私有文件 | 禁止入库 | 默认云存储桶仅存公开媒体；有私有需求时另建私有桶，不复用本链路 |

**不采用 Referer 白名单的理由**：框架 `DEFAULT_SECURITY_HEADERS` 固定 `Referrer-Policy: no-referrer`（依据：`cloudfunctionone/packages/runtime/src/middleware/http/response.ts:17`），浏览器不会为页面内 CDN 图片发送 Referer；覆盖整套安全头将降低全局隐私基线，且 Referer 本身可伪造、空 Referer 策略无法两全。因此防盗链目标收敛为「禁止枚举 + 路径不可猜测 + CDN 限速 + 访问日志审计」，正文媒体作为公开资产不做热链强拦截。若后续出现付费内容等强防盗需求，需另建私有桶并使用 CDN URL 时间戳鉴权签名，与「正文长期稳定链接」重新权衡，当前不做。

**域名与配置约束**：

- `VITE_FILE_DOMAIN` 必须配置为可信 CDN 域名（仅 `http/https`），`getMediaUrl(fileKey)` 校验协议与域名格式；禁止把对象存储源站裸域名写入正文或前端配置。
- CDN 带宽限速与桶权限属于平台侧配置，不在代码中硬编码密钥；代码只消费 `VITE_FILE_DOMAIN`。

---

## 5. 功能模块划分

| 编号 | 模块 | 职责 | 关键约束 |
|---|---|---|---|
| M1 | 存储端口 `ContentStorage` | 基于 `BucketStorageService` 封装 `createSignedUploadUrl`、`verifyObject`、`readObjectHeadTail`、`createSignedUrl`、`remove`、`cleanupOrphans`；桶名取自 `MEDIA_STORAGE_BUCKET`（默认 `cbos`） | 必须注入租户归属前缀；实例延迟初始化；错误按 `code` 判定而非 message |
| M2 | 上传策略校验 | 复用 `cloudsdkone` 的 `validateUploadPolicy`、`validatePresignExpiry`；`packages/shared-utils/` 仅实现魔数检测与文件名消毒 | 禁止重复实现白名单与大小策略；服务端 confirm 必须独立执行，不信任前端结论 |
| M3 | 媒体端点 | `/content/admin/media/{presign,confirm,sign,list,get,relations,update,delete}` | 全部经 `adminGuards` 与 V4 包络；confirm 注入 `ctx.scope.uid`；presign/confirm 独立限流配额 |
| M4 | 前端对外接口 | `useMediaPicker`、`useMediaUpload`、`useMediaAdmin`、`MediaPickerDialog` | 媒体页与编辑器共用同一上传逻辑，禁止页面内重复实现 |
| M5 | 长期 URL 工具 | `getMediaUrl(fileKey)` 按 `VITE_FILE_DOMAIN` 与 `MEDIA_STORAGE_BUCKET` 组装并校验域名 | 环境变量缺失或域名非法时禁止伪造链接或回退短期签名链接 |
| M6 | posts 联动与删除保护 | `cbos.posts` 触发器自动同步 `cbos.upload_relations`，外键级联清理；`content_upload_relation_list` 提供关联查询与删除校验 | 先检查引用再删记录，失败不得静默吞掉；关系表以 `fileKey` 稳定匹配 |
| M7 | 上传者归属 | `cbos.uploads.uploaded_by` 记录会话 UID，在 `MediaItem.uploadedBy` 透出并支持按上传者筛选 | 服务端会话是唯一权威，禁止客户端自报；内容寻址冲突保留首次上传者 |
| M8 | 类型与内容防线 | L1~L5 纵深防御：白名单、魔数、大小、文件尾、存储响应头与正文 URL 白名单 | 禁止 SVG/HTML/脚本；核验失败立即清理云对象，拒绝原因可观测 |
| M9 | 访问隔离与配额 | 公有读私有写桶、禁止列举、CDN 限速、上传专属限流与孤儿对象清理 | 正文只用 CDN 域名；不做 Referer 白名单；不引入运行时密钥配置 |

---

## 6. 接口定义

### 6.1 端点总览

| 方法 | 路径 | 权限码 | 请求 | 响应 `result` |
|---|---|---|---|---|
| POST | `/content/admin/media/presign` | `CONTENT_UPDATE` | `{ fileName, md5, mimeType, sizeBytes }` | `MediaPresignResult` |
| POST | `/content/admin/media/confirm` | `CONTENT_UPDATE` | `MediaConfirmInput`（不含 uid） | `MediaItem`（含 `uploadedBy`） |
| POST | `/content/admin/media/sign` | `CONTENT_READ` | `{ id, expiresInSeconds? }` | `{ url, expiresIn }` |
| POST | `/content/admin/media/list` | `CONTENT_READ` | `{ limit?, offset?, mimeType?, uploadedBy? }` | `{ items: MediaItem[]; total: number }` |
| POST | `/content/admin/media/get` | `CONTENT_READ` | `{ id }` | `{ item: MediaItem }` |
| POST | `/content/admin/media/relations` | `CONTENT_READ` | `{ id }` | `{ items: UploadRelationRef[] }` |
| POST | `/content/admin/media/update` | `CONTENT_UPDATE` | `{ id, title }` | `{ id }` |
| POST | `/content/admin/media/delete` | `CONTENT_UPDATE` | `{ id }` | `{ id }` |

- 所有请求体由服务端注入 `tenantId`（依据：`apps/src/services/content.service.ts:31-38`）；路由路径常量集中在 `ContentEndpoint`（依据：`packages/contracts/content.ts:119`）。
- `confirm` 的上传者 UID 由服务端会话注入，请求体不接受 `uploadedBy`；`list` 的 `uploadedBy` 仅作筛选条件；`sign` 的 `expiresInSeconds` 经 `validatePresignExpiry` 钳制到 ≤900 秒。
- 成功响应遵循 V4 包络 `{ code?, message?, result, requestId }`；失败只含 `code`、`message`、`requestId`（依据：`docs/framework.md:156`）。

### 6.2 数据类型

```ts
interface MediaPresignResult {
    fileKey: string
    signedUrl: string
    token: string
    ext: string
}

interface MediaListResult {
    items: MediaItem[]
    total: number
}

interface MediaConfirmInput {
    fileKey: string
    originalName: string
    sizeBytes: number
    mimeType: string
    width: number
    height: number
}

interface MediaItem {
    id: number
    fileKey: string
    url: string          // 长期公开访问链接，同时作为引用匹配锚点
    mimeType: string
    sizeBytes: number
    width: number
    height: number
    title: string
    uploadedBy: string | null   // 上传者 UID，来自 cbos.uploads.uploaded_by
    createdAt: string
}

interface UploadRelationRef {
    refType: 'post' | 'page' | 'revision' | 'menu'
    refId: number
    postTitle: string
    postSlug: string
}
```

### 6.3 错误码

| 错误码 | 场景 | HTTP 状态 |
|---|---|---|
| `PARAMS_INVALID` | zod 校验失败、`md5` 格式非法或路径非法 | 400 |
| `MEDIA_TYPE_UNSUPPORTED` | 扩展名、声明 MIME 或魔数真实类型不在白名单 | 400 |
| `MEDIA_VERIFY_FAILED` | 对象不存在、大小不符、魔数与扩展名不一致或文件尾不完整 | 400 |
| `MEDIA_SIZE_EXCEEDED` | 声明或实际大小超过 10MB 上限 | 413 |
| `MEDIA_IN_USE` | 删除时 `cbos.upload_relations` 仍存在引用关系 | 409 |
| `STORAGE_OPERATION_FAILED` | 云存储请求失败（保留底层 `error.code`） | 502 |

接口限流由框架守卫统一返回 `RATE_LIMITED`（429），存储故障必须独立错误码，禁止伪装成限流。

### 6.4 数据库函数契约

| 对象 | 类型 | 入参 / 触发时机 | 返回值 | 说明 |
|---|---|---|---|---|
| `public.content_upload_relation_sync` | `FUNCTION plpgsql SECURITY DEFINER` | `p_tenant_id text, p_ref_type text, p_ref_id bigint, p_file_keys text[]` | `jsonb { synced }` | 清空该引用方旧关系后按 `file_key` 精确匹配 `cbos.uploads` 批量写入；由触发器调用，禁止前端直连 |
| `public.content_upload_relation_list` | `FUNCTION sql STABLE SECURITY DEFINER` | `p_tenant_id text, p_upload_id bigint` | `jsonb UploadRelationRef[]` | 关联 `cbos.posts` 返回引用明细，供删除保护与关联查询共用 |
| `public.trigger_post_upload_relations` | `TRIGGER FUNCTION plpgsql SECURITY DEFINER` | `cbos.posts` 的 `AFTER INSERT OR UPDATE OF content, post_type` | `trigger` | 提取 `NEW.content` 图片 URL、剥离域名取 `fileKey` 并调用同步函数 |

`content_media_register` 已接收 `p_uploaded_by text` 并以 `NULLIF(p_uploaded_by, '')` 写入 `cbos.uploads.uploaded_by`，`content_media_list` / `content_media_get` 补出 `uploadedBy` 并支持 `p_uploaded_by` 筛选，`content_media_list` 返回匹配筛选条件的 `total`，`ON CONFLICT ... DO UPDATE` 不覆盖 `uploaded_by`（最终态依据：`packages/database/schema/0005_content_rpc.sql`；增量历史见 `packages/database/migrations/0013_media_rpc.sql`）。

全部函数固定 `SET search_path = pg_catalog, cms`，撤销 `PUBLIC` 执行权、仅授予 `service_role`；触发器函数仅由数据库调用，不通过 `RdbService.rpc` 暴露。云函数经 `RdbService.rpc` 参数化调用，禁止拼接 SQL。

### 6.5 静态上传策略常量

| 常量 | 取值 | 位置 |
|---|---|---|
| `ALLOWED_IMAGE_MIMES` | `image/jpeg`, `image/png`, `image/gif`, `image/bmp`, `image/webp` | `packages/contracts/content.ts`，传入 `validateUploadPolicy` |
| `ALLOWED_IMAGE_EXTENSIONS` | `jpg`, `jpeg`, `png`, `gif`, `bmp`, `webp` | `packages/contracts/content.ts`，传入 `validateUploadPolicy` |
| `MAX_UPLOAD_BYTES` | `10 * 1024 * 1024` | `packages/contracts/content.ts`，传入 `validateUploadPolicy` 与桶 `fileSizeLimit` |
| `MAX_PRESIGN_EXPIRY_SECONDS` | `900` | `packages/contracts/content.ts`，经 `validatePresignExpiry` 钳制 |
| `UPLOAD_RATE_LIMIT` | `20 req / 60s`（按 UID 与 IP） | `cloudfunctions/content/routes/shared.ts` |
| `MAGIC_CHECK_LENGTH` / `TAIL_CHECK_LENGTH` | `32` / `64` | `packages/shared-utils/` |
| `MAX_EXTRACT_URLS` | `200` | `packages/database/schema/0005_content_rpc.sql` |

---

### 6.6 自定义文件模块与上传策略接口

当前文件服务由 `cloudfunctions/service` 承载，文件归属目录由 `cbos.file_module` 运行时表和 `defineModule.fileModules` 声明共同驱动；模块策略只能在全局白名单与 10MB 上限内收紧。

**自定义参数**

| 参数 | 位置 | 类型 | 说明 |
| --- | --- | --- | --- |
| `fileModules[]` | `module.ts` 的 `defineModule` | `FileModuleDefinition[]` | 声明业务文件归属目录，经 `file_module_sync` 或模块 SQL 写入 |
| `key` / `label` / `order` | `FileModuleDefinition` | `string` / `string` / `number` | 模块键（`^[a-z][a-z0-9_]{0,31}$`）、展示名（1–64）、排序 |
| `maxBytes` | `FileModuleDefinition` | `number \| null` | 模块大小上限，不超过 `MAX_UPLOAD_BYTES` |
| `policy.allowedMimes` / `policy.allowedExtensions` | `FileModuleDefinition` | `readonly string[]` | 允许类型子集，取全局 `ALLOWED_UPLOAD_MIMES` / `ALLOWED_UPLOAD_EXTENSIONS` 交集 |
| `module` | `/file/upload-policy`、`/file/upload-token`、`/file/record`、`/file/list` | `string` | 文件归属模块键；`record` 与 `list` 可省略（`record` 缺省 `attachment`） |
| `sizeBytes` | `/file/upload-token` | `number?` | 可选声明大小，用于签发前按模块上限预检 |
| `allowedMimes` / `allowedExtensions` / `maxBytes` | `/file/upload-policy` 响应 | `string[]` / `string[]` / `number` | 生效策略：大小取全局与模块较小值，类型取交集 |
| `version` | `/admin/file-module/upsert` | `number?` | 模块目录版本 CAS，不匹配返回 409 `CONFLICT` |

全局上传白名单由 `packages/contracts/content.ts` 声明：图片 jpeg/png/gif/bmp/webp、视频 mp4/webm/ogg、文档 pdf/doc/docx/xls/xlsx/ppt/pptx；文档需通过 PDF 头尾、OLE 魔数或 OOXML ZIP 中央目录（`[Content_Types].xml` 与 `word/`、`xl/`、`ppt/` 主文档）核验。

**接口方法**

| 方法 | 路径 | 鉴权 | 请求体 | 响应 `result` / 说明 |
| --- | --- | --- | --- | --- |
| POST | `/service/file/modules` | 公开只读 + 限流 | `{}` | `{items: FileModuleOption[]}`，仅启用目录并包含 `policy` |
| POST | `/service/file/upload-policy` | 公开只读 + 限流 | `{module?}` | `FileUploadPolicy`，未知或停用模块返回 400 `INVALID_MODULE` |
| POST | `/service/file/upload-token` | `file:manage` | `{module, md5, ext, sizeBytes?}` | `{fileKey, uploadUrl, token, ext}`；校验模块启用、扩展名与大小策略 |
| POST | `/service/file/record` | `file:manage` | `{fileName, mimeType, sizeBytes, storagePath, md5, module?}` | `FileItem`；模块启用、策略、大小、摘要与路径一致性及魔数/ZIP/文件尾必须全部通过；`fileUrl` 由服务端按 `VITE_FILE_DOMAIN` 与桶名生成，不接受客户端传入 |
| POST | `/service/admin/file-module/list` | `file:manage` | `{}` | `{items: FileModuleAdminItem[]}`，含 `status`、`source`、`version`、`policy` |
| POST | `/service/admin/file-module/upsert` | `file:manage` | `{key, label, order?, status?, maxBytes?, policy?, version?}` | `{item: FileModuleAdminItem}`；停用存在引用的模块返回 409 `FILE_REFERENCED` |
| POST | `/service/admin/file-module/delete` | `file:manage` | `{key}` | `{key}`；存在文件引用返回 409 `FILE_REFERENCED` |
| POST | `/service/admin/file-module/sync` | `file:manage` | `{modules: FileModuleDefinition[]}` | `{inserted, skipped}`；仅插入缺失项，不覆盖已有运行时配置 |

错误码：`PARAMS_INVALID`（400，参数/策略格式非法）、`INVALID_MODULE`（400，模块未启用）、`MEDIA_TYPE_UNSUPPORTED`（400，类型不在策略内）、`INVALID_SIZE` / `MEDIA_VERIFY_FAILED`（400，大小或内容校验失败）、`FILE_REFERENCED`（409，被引用模块不可停用/删除）、`CONFLICT`（409，目录版本冲突）、`STORAGE_UNAVAILABLE`（503，存储异常）。前端通过 `useFileModules()` / `useUploadPolicy(module)` 读取目录与策略，上传前按策略预检并在登记前由服务端复核。

## 7. 数据模型与存储约定

| 对象 | 约定 |
|---|---|
| 云存储桶 | 桶名取自环境变量 `MEDIA_STORAGE_BUCKET`，留空默认 `cbos`（默认常量 `DEFAULT_MEDIA_STORAGE_BUCKET` 定义于 `packages/contracts/content.ts`；前端经 `import.meta.env.MEDIA_STORAGE_BUCKET` 注入，相关云函数经 `optionalEnvKeys` 注入）；设置为公有读私有写、禁止列举、桶级 `fileSizeLimit: '10MB'`，对象路径必须位于 `${tenantId}/` 前缀内；仅存公开媒体 |
| 对象命名 | `uploads/{tenantId}/{md5 前两位}/{md5}.{ext}`，`md5` 匹配 `/^[0-9a-f]{32}$/`，`ext` 在 presign 由白名单映射生成候选值、在 confirm 由魔数校验确认；登记时校验摘要与路径一致；路径禁止 `..`、前导 `/`、控制字符与编码穿越 |
| 媒体主表 | `cbos.uploads` 已有 `(tenant_id, file_key)` 唯一约束与 `uploaded_by TEXT NULL` 上传者列（依据：`packages/database/schema/0002_content_domain.sql`）；`content_media_register` 通过 `ON CONFLICT ... DO UPDATE` 保证幂等并保留首次 `uploaded_by`（依据：`packages/database/schema/0005_content_rpc.sql`）；`url` 必须写入长期链接，`uploaded_by` 必须写入会话 UID |
| 引用关系表 | `cbos.upload_relations`（最终态见 `packages/database/schema/0002_content_domain.sql`，增量见 `0012_upload_relation.sql`）：`tenant_id, upload_id, ref_type, ref_id, created_at`；唯一约束 `(tenant_id, upload_id, ref_type, ref_id)`；外键 `upload_id → cbos.uploads(id) ON DELETE CASCADE`、`ref_id → cbos.posts(id) ON DELETE CASCADE`；索引 `(tenant_id, ref_type, ref_id)` 与 `(tenant_id, upload_id)` |
| 上传者索引 | `cbos.uploads` 增加 `(tenant_id, uploaded_by)` 索引供按用户筛选媒体；不新增用户表外键，用户身份由 CloudBase Auth 与 `tenant_user` 体系管理 |
| 响应头与分发 | CDN 侧配置带宽与并发限速；对象响应头固定 `Content-Type`、`Content-Disposition: inline`、`X-Content-Type-Options: nosniff`；管理端预览走短期签名，公开正文走 `VITE_FILE_DOMAIN + MEDIA_STORAGE_BUCKET + fileKey`，私有文件不得存入默认桶 |
| 限流 | presign/confirm 使用独立配额，存储故障与真实超频必须区分错误码，禁止统一伪装成限流 |

---

## 8. 安全与可观测性约束

| 风险 | 控制措施 |
|---|---|
| 改扩展名上传恶意代码 | L3 读取对象前 32 字节做魔数判定，真实类型必须在白名单且与候选扩展名一致；尾 64 字节完整性校验阻断畸形文件；扩展名不从客户端文件名取 |
| SVG / HTML / 脚本上传 | 全局白名单仅图片/视频与 PDF/OLE/OOXML 文档，禁止 `image/svg+xml`、`text/html`、`application/javascript`、`application/octet-stream`；文档须通过魔数、ZIP 目录与文件尾核验；禁止按扩展名回落 |
| 越过前端直接调用接口 | presign 与 confirm 均经 `adminGuards`、独立限流与 `assertPathInPrefix`；presign 校验 `md5` 格式与 `sizeBytes`；凭据绑定 `fileKey` + `Content-Type` + ≤900 秒有效期 |
| 超大文件带宽消耗 | presign 声明 `sizeBytes` 并经 `validateUploadPolicy` 校验；桶级 `fileSizeLimit: '10MB'`；confirm `info(fileKey)` 实测大小；超限立即清理云对象 |
| 签名重放与跨租户越权 | `fileKey` 含 `tenantId` 前缀，凭据不可跨用户/路径复用；confirm 以会话 uid 登记，不信任请求体 |
| 伪造登记或上传者 | `uploaded_by` 只由 `ctx.scope.uid` 注入；请求体中的 `uploadedBy` / `uid` 一律忽略；无 uid 会话禁止登记；内容寻址冲突保留首次上传者 |
| 跨租户访问 | `BucketStorageService` 配置 `prefix` 并在签发与确认阶段执行 `assertPathInPrefix`；关系表与 RPC 全部强制 `tenant_id` 条件 |
| 路径穿越与注入 | 复用 `cloudsdkone/modules/storage/path.ts` 的循环解码校验；文件名统一消毒；触发器正则使用固定字面量、仅放行 `http/https`，禁止动态拼接 SQL |
| 短期链接失效与关联漂移 | 正文与媒体库统一使用长期 CDN URL；关系表以 `fileKey` 匹配，CDN 域名变更不影响关联 |
| 存储型 XSS | 正文 HTML 净化后渲染；图片 URL 仅允许 `VITE_FILE_DOMAIN` 或白名单域名；`nosniff` + 禁止 SVG；静态桶不执行服务端代码 |
| 桶枚举与带宽盗刷 | 桶禁止列举；对象路径含 `tenantId` 与 `md5` 不可猜测；CDN 带宽与并发限速；不启用与框架 `no-referrer` 冲突的 Referer 白名单 |
| 关系表膨胀 | 触发器内对 URL 去重并限制单次最多 200 条、单条 URL 长度 ≤ 2048；超长 URL 不落关系 |
| 凭证泄露 | 前端零 SecretId/SecretKey；上传凭据短期有效且限定目标 `fileKey`；CDN 限速配置仅存平台侧 |
| 误删正在使用的媒体 | 删除前查询 `cbos.upload_relations`，命中即返回 `409 MEDIA_IN_USE`；查询失败直接上抛，禁止静默放行 |
| 删除顺序不一致 | 先删数据库记录再删云对象；云对象删除失败输出 `info` 级错误摘要，由孤儿对象清理任务处理 |
| 关系同步失败 | 触发器异常随 `cbos.posts` 写入事务回滚，错误按 `code` 记录 info 级结构化摘要；禁止吞错造成关系表与正文不一致 |
| 故障掩盖 | 云存储异常保留底层 `error.code` 并按 `console.info` 输出结构化摘要，保证 CLS info 级采集可见；生产环境禁止按泛化后的 message 判错；拒绝原因区分 `MEDIA_TYPE_UNSUPPORTED` / `MEDIA_VERIFY_FAILED` / `MEDIA_SIZE_EXCEEDED` / `STORAGE_OPERATION_FAILED` |

---

## 9. 文件组织与改动清单

| 文件 | 改动 |
|---|---|
| `packages/contracts/content.ts` | 替换 `ADMIN_MEDIA_REGISTER` 为 `ADMIN_MEDIA_PRESIGN` / `CONFIRM` / `SIGN` / `RELATIONS`；新增 `MediaPresignInput` / `MediaPresignResult` / `MediaConfirmInput` / `UploadRelationRef`；`MediaItem` 补 `uploadedBy`；声明 5 类白名单与 10MB 等策略常量 |
| `packages/shared-utils/media-verify.ts`（新增） | 魔数判定、文件尾完整性、WebP RIFF 长度与文件名消毒纯函数 |
| `packages/database/migrations/0012_upload_relation.sql`（新增） | `cbos.upload_relations` 表与外键；`content_upload_relation_sync` / `_list` 函数；`cbos.posts` 触发器；`cbos.uploads(tenant_id, uploaded_by)` 索引；撤销 `PUBLIC` 仅授 `service_role` |
| `packages/database/migrations/0013_media_rpc.sql`（新增） | `content_media_list` 返回 `{ items, total }` 并补出 `uploadedBy` / `p_uploaded_by`；`content_media_get` 补出 `uploadedBy`；`content_media_register` 冲突保留首次 `uploaded_by`；新增 `content_media_orphan_check` |
| `packages/database/schema/0002_content_domain.sql`、`0005_content_rpc.sql` | 上述表结构与媒体/引用 RPC 的全新建库最终态定义 |
| `cloudfunctions/content/lib/{config,storage,rpc,response}.ts` | 读取 `VITE_FILE_DOMAIN`；`ContentStorage` 改用 `BucketStorageService` 提供 `createSignedUploadUrl` / `info` / `readObjectHeadTail` / `remove` / `listPaths` / `cleanupOrphans`；`ContentRpc` 补 `listUploadRelations` 与 `uploadedBy`；存储异常归一为 `STORAGE_OPERATION_FAILED` 并 info 级输出 |
| `cloudfunctions/content/routes/{fields,media,shared,index}.ts`、`middleware/guards.ts` | 实现 presign/confirm/sign/relations/list/get/update/delete；移除 `mediaRegister` 与列表逐条短签；confirm 校验魔数/首尾/大小并注入 `ctx.scope.uid`；删除前校验 `MEDIA_IN_USE`；上传端点叠加 20 req/60s 配额 |
| `apps/src/services/content.service.ts` | `mediaRegister` 替换为 `mediaPresign` / `mediaConfirm`，新增 `mediaSign` / `mediaRelations`；`mediaList` 支持 `uploadedBy` |
| `apps/src/hooks/{useMediaUpload,useMediaAdmin,useMediaPicker,useImageProcess}.ts`、`index.ts` | 对外统一导出；`useMediaUpload` 完成 L1 预检与 presign/直传/confirm；`useMediaAdmin` 补 `relations`；`useMediaPicker` 桥接统一弹窗；`useImageProcess` 提升到公共 Hook |
| `apps/src/utils/{md5,media-url,image-process,index}.ts` | 浏览器端 MD5、`getMediaUrl` 域名与路径校验、`imageMogr2` 参数构建 |
| `packages/components/MediaPickerDialog.tsx`（提升） | 合并上传与列表选择，回传 `MediaItem.url`，仅允许 5 类图片 |
| `apps/src/pages/Content/{index.tsx,media/index.tsx}`、`public/locales/{zh-CN,en}.json` | 消费统一接口，删除编辑器弹窗样板，展示上传者与引用明细并补翻译键 |
| `apps/vite.config.ts` | 生产 CSP `img-src` 仅放行合法 `VITE_FILE_DOMAIN` 的 origin |
| `cloudfunctions/auditor/lib/media-cleaner.ts`、`index.ts` | 挂载孤儿对象清理，经 `content_media_orphan_check` 对照登记记录后调用 `cleanupOrphans` |
| `__tests__/{content,use-media-admin,md5,image-process}.test.ts` | 覆盖字段校验、21 条端点、options 收窄、MD5 向量、图片处理参数与注入防护；触发器联动由数据库集成验证 |

---

## 10. 实施阶段与验证

| 阶段 | 状态 | 交付内容 | 验收标准 |
|---|---|---|---|
| P1 | 已实施 | 契约、白名单与魔数/文件尾校验、`presign`/`confirm`/`sign`、长期 URL、上传者注入与透出、移除 `mediaRegister` 与列表短签 | 合法图片上传成功；伪装扩展名、SVG、超限与非法 `md5` 均被拒绝；`uploaded_by` 恒为会话 UID 且去重保留首次上传者；预览签名 ≤900 秒过期 |
| P2 | 已实施 | `useMediaUpload`、`useMediaPicker`、提升 `MediaPickerDialog`、媒体页与编辑器接入 | 媒体页与编辑器共用同一上传与选择入口；`RichTextEditor` 契约不变 |
| P3 | 已实施（迁移待应用） | `packages/database/schema/0002_content_domain.sql` 外键与 `0005_content_rpc.sql` 触发器（增量见 `0012_upload_relation.sql`）、`media/relations` 端点、删除保护与限流 | 直接更新 `cbos.posts.content` 即自动刷新 `cbos.upload_relations`；CDN 域名变更不影响关联；触发器异常导致 `cbos.posts` 写入回滚；删除 `cbos.posts` 行自动级联清理；被引用媒体删除返回 `MEDIA_IN_USE` |
| P4 | 代码已实施（平台配置待手工） | `VITE_FILE_DOMAIN` 域名校验、CSP `img-src` 放行、`auditor` 孤儿对象清理 | 桶禁止列举、CDN 限速生效、正文图片长期可访问；孤儿对象可被清理；框架 `DEFAULT_SECURITY_HEADERS` 未被覆盖 |

平台侧待办：应用 `0012`/`0013` 迁移、配置 `VITE_FILE_DOMAIN` 并重部署 `content` / `auditor` 云函数与前端、设置桶权限与 CDN 限速；未配置合法 `VITE_FILE_DOMAIN` 时 `confirm` 拒绝登记且不回退短期签名链接。

验证命令：

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

测试必须逐项列出通过/失败结果；真实上传、访问隔离、编辑器插图、关联展示与删除交互由用户手工核对。

---

## 11. 代码索引

| 位置 | 与方案的关系 |
|---|---|
| `e:/Revisions/shop.dev/backend/src/modules/file/utils/{magic-bytes,sanitize}.ts`、`file-relation.service.ts` | 魔数表、文件名消毒与 `extractImageUrls`、`syncRelations` 全量同步范式 |
| `e:/Revisions/webianone/cloudbase/sdk/modules/storage/presign-guard.ts`、`middleware/middleware-chain.ts` | 路径/MIME/大小/有效期钳制与上传专属限流范式 |
| `e:/Revisions/shop.wxamp/cloudbase/common/services/file-relation.ts`、`utils/extract-image-urls.ts` | 引用同步入口契约、去重规则与 http/https 安全提取正则 |
| `packages/database/schema/0002_content_domain.sql` | `cbos.posts`、`cbos.uploads`（含 `uploaded_by`）表结构与唯一约束 |
| `packages/database/schema/0005_content_rpc.sql` | 内容/菜单/媒体写入链路与 `content_media_register` 的 `p_uploaded_by` 入参 |
| `cloudfunctions/content/lib/storage.ts` | `ContentStorage` 端口与基于 `BucketStorageService` 的云存储实现 |
| `cloudfunctions/content/routes/media.ts`、`shared.ts`、`middleware/guards.ts` | 媒体端点、`ctx.scope.uid` 注入口径、守卫链、上传专属限流与 `DEFAULT_SECURITY_HEADERS` |
| `cloudfunctions/content/lib/rpc.ts` | `content_media_*` / `content_upload_relation_list` RPC 封装与 DTO 白名单 |
| `apps/src/hooks/{useMediaUpload,useMediaAdmin,useMediaPicker,useImageProcess}.ts`、`apps/src/services/content.service.ts` | 对外上传、媒体管理与选择器 Hook 及服务实现 |
| `apps/src/utils/{md5,media-url,image-process}.ts`、`packages/shared-utils/media-verify.ts` | 浏览器 MD5、长期链接校验、图片处理参数与魔数/文件尾核验 |
| `apps/src/cloudbase/provider.tsx`、`cloudsdkone/core/init-options.ts`、`cloudsdkone/adapters/storage.ts`、`cloudsdkone/modules/storage/{bucket-service,path}.ts` | V4 SDK GATEWAY 模式、上传策略校验、路径校验与 Bucket 门面 |
| `cloudfunctionone/packages/runtime/src/middleware/http/response.ts`、`cloudfunctions/content/index.ts` | `DEFAULT_SECURITY_HEADERS`（含 `Referrer-Policy: no-referrer`）安全基线 |
| `apps/src/pages/Media/MediaPage.tsx`、`apps/src/pages/Content/index.tsx`、`packages/components/MediaPickerDialog.tsx`、`components/RichTextEditor.tsx` | 媒体页、编辑器插图与统一选择弹窗 |
| `packages/contracts/content.ts`、`packages/contracts/permission.ts` | 媒体 DTO、端点常量与权限码 |
| `docs/index.md`、`docs/framework.md` | 文档索引与底座契约 |
