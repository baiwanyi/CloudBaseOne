# 内容管理规范（Posts）

| 元数据 | 值 |
|---|---|
| 状态 | 已实施 |
| 版本 | 1.0.0 |
| 日期 | 2026-12-25 |
| 范围 | `apps/src/pages/Content/`、`apps/src/services/content.service.ts`、`apps/src/register/router.ts`、`cloudfunctions/content/`、`packages/contracts/{content,post-type}.ts`、`packages/register/{post-types,define-post-type}.ts`、`packages/database/{migrations,schema}/` |
| 事实来源 | 以代码实际实现为准；文档与代码冲突时以代码为准并同步修订 |

本文档描述内容域（文章、页面、自定义内容类型与分类法）的当前实现、接口与用法。媒体上传与菜单管理复用同一云函数，其专用链路见 [`media.md`](./media.md)。

---

## 目录

- [1. 概述](#1-概述)
- [2. 架构](#2-架构)
- [3. 数据模型](#3-数据模型)
- [4. 内容类型](#4-内容类型)
- [5. 接口定义](#5-接口定义)
- [6. 前端路由与编辑链路](#6-前端路由与编辑链路)
- [7. 权限与安全](#7-权限与安全)
- [8. 代码索引](#8-代码索引)
- [9. 验证结果](#9-验证结果)

---

## 1. 概述

### 1.1 功能与边界

内容模块提供多租户内容管理：列表分页、按不可变公开标识新建/编辑、发布/下线、删除、分类法读取与内容类型注册下发。正文以 Markdown 原文存储，由 `@baiwanyi/mdeditor` 编辑，媒体库图片以 Markdown 图片语法插入。

功能边界：

- 公开读取只能返回 `status = 'published'` 且 `visibility = 'public'` 的内容，由 PostgreSQL RPC 强制过滤，函数层不做草稿回退。
- 管理端读写经 CloudBase Auth Bearer 身份 + 权限码守卫；租户标识由服务端身份推导，不接受调用方自报。
- 内容写入与正文图片引用同步由数据库触发器在同一事务内完成。
- 内置 `menu` / `revision` 类型由系统专用 RPC 维护，不通过内容编辑页写入。

### 1.2 术语

| 术语 | 含义 |
|---|---|
| `public_id` | `cbos.posts.public_id`，数据库 `gen_random_uuid()` 生成的不可变 UUID，作为编辑页路由标识；与自增 `id` 一一对应但不暴露在 URL |
| `post_type` | 内容类型键，存储于 `cbos.posts.post_type`，由注册表校验 |
| `slug` | 租户内按 `(tenant_id, post_type, slug)` 唯一的业务标识，公开详情按 slug 读取 |
| V4 包络 | 云函数统一响应 `{code?, message?, result?, requestId}`；成功含 `result`，失败含 `code`/`message` |
| 块级回写 | MDEditor 以顶层 Markdown 块为单位计算差异，经 `EditorHost` 回写 Markdown 原文 |

---

## 2. 架构

### 2.1 分层组件

```mermaid
flowchart TB
    subgraph Client["前端"]
        LIST["apps/src/pages/Content/ContentPage.tsx<br/>列表、发布、删除、类型筛选"]
        EDIT["apps/src/pages/Content/PostEditorPage.tsx<br/>独立新建/编辑页"]
        EDITOR["layout/RichTextEditor.tsx<br/>@baiwanyi/mdeditor + createLocalHost"]
        HOOKS["hook/useContent*.ts、hook/usePostEditor.ts"]
        SVC["apps/src/services/content.service.ts<br/>contentAdminService / publicContentService"]
        ROUTER["apps/src/register/router.ts<br/>/content、/content/post/:publicId"]
    end
    subgraph Fn["cloudfunctions/content"]
        ROUTES["routes/{public,admin,post-types}.ts<br/>zod 校验 + 守卫 + 路由分发"]
        RPC["lib/rpc.ts<br/>ContentRpc 端口与 DTO 白名单装配"]
        MW["middleware/guards.ts<br/>Bearer 身份、权限码、限流、租户"]
    end
    subgraph DB["PostgreSQL（cbos）"]
        POSTS[("cbos.posts / postmeta / terms")]
        REL[("cbos.upload_relations")]
        FN[("public.content_* RPC<br/>SECURITY DEFINER")]
    end
    LIST --> HOOKS --> SVC --> ROUTES
    EDIT --> HOOKS
    EDIT --> EDITOR
    ROUTES --> RPC --> FN
    FN --> POSTS
    POSTS -.触发器.-> REL
```

| 层 | 职责 | 关键文件 |
|---|---|---|
| 页面 | 列表与独立编辑页，不直接写请求 | `apps/src/pages/Content/ContentPage.tsx`、`PostEditorPage.tsx` |
| 组合器 | TanStack Query 管理服务端状态，表单草稿本地管理 | `apps/src/pages/Content/hook/` |
| 服务 | 统一请求内核注入 Bearer 令牌，租户由服务端推导 | `apps/src/services/content.service.ts` |
| 路由 | zod 入参校验、守卫组合、响应包络 | `cloudfunctions/content/routes/` |
| RPC 端口 | 参数化调用 PG 函数，逐字段装配 DTO | `cloudfunctions/content/lib/rpc.ts` |
| 数据库 | 表、唯一约束、RLS、SECURITY DEFINER 函数、触发器 | `packages/database/schema/`、`migrations/` |

### 2.2 编辑回写时序

```mermaid
sequenceDiagram
    participant U as 用户
    participant E as MDEditor (EditorScreen)
    participant H as createLocalHost
    participant P as PostEditorPage / usePostEditor
    participant S as content 云函数
    U->>E: 输入 Markdown 正文
    E->>H: applyChanges（syncDebounceMs=0）
    H->>P: save(markdown) → onChange
    P->>P: setDraft 更新 formData.content
    U->>P: 点击保存
    P->>S: POST /content/admin/upsert {id?, postType, slug, title, content, excerpt, status, visibility}
    S->>S: zod 校验 + content:update 守卫 + content_admin_upsert
    S-->>P: {result: {id, publicId}}
    P->>P: invalidate ['content'] 并 navigate('/content')
```

---

## 3. 数据模型

### 3.1 `cbos.posts`

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | `BIGSERIAL` | `PRIMARY KEY` | 内部主键，仅用于写入与关联，不出现在 URL |
| `public_id` | `TEXT` | `NOT NULL DEFAULT gen_random_uuid()::text`，唯一索引 `uq_cbos_posts_public_id` | 不可变公开标识，编辑页路由参数 |
| `tenant_id` | `TEXT` | `NOT NULL` | 租户隔离键 |
| `post_type` | `TEXT` | `NOT NULL DEFAULT 'post'` | 内容类型键，由注册表白名单校验 |
| `slug` | `TEXT` | `NOT NULL`，唯一约束 `(tenant_id, post_type, slug)` | 业务标识，公开详情按此查询 |
| `title` / `content` / `excerpt` | `TEXT` | `NOT NULL DEFAULT ''` | `content` 存 Markdown 原文 |
| `status` | `TEXT` | `NOT NULL DEFAULT 'draft'` | `draft` / `published` / `trash` |
| `visibility` | `TEXT` | `NOT NULL DEFAULT 'public'` | `public` / `private` |
| `parent_id` / `author_uid` | `BIGINT` / `TEXT` | `NULL` | 父级与作者 UID |
| `published_at` | `TIMESTAMPTZ` | `NULL` | 首次发布时写入 |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | 创建与更新时间 |

索引：`idx_cbos_posts_list(tenant_id, post_type, status, published_at DESC)`、`idx_cbos_posts_parent(tenant_id, parent_id)`。

### 3.2 关联与同步

| 对象 | 说明 |
|---|---|
| `cbos.postmeta` | `(tenant_id, post_id, meta_key)` 唯一，详情 RPC 以 `meta` 对象白名单返回 |
| `cbos.terms` / `term_taxonomy` / `term_relationships` | 分类法存储，按 `post_type` 关联 |
| `cbos.upload_relations` | `(tenant_id, upload_id, ref_type, ref_id)` 唯一，`ref_type = post_type`、`ref_id = posts.id`；删除内容行时级联清理 |
| `trigger_post_upload_relations()` | `AFTER INSERT OR UPDATE OF content, post_type` 触发，以正则提取 `src="..."` 与 `![...](...)` 的 http/https 图片 URL，去重上限 200，剥离域名取 `file_key` 精确匹配 `cbos.uploads` 后同步关联 |
| RLS | `cbos.posts` 等 11 张核心表启用并 FORCE RLS，策略 `tenant_isolation` 按 `current_setting('app.tenant_id', true)` 隔离 |

### 3.3 主要 RPC

| 函数 | 入参 | 返回 |
|---|---|---|
| `content_public_list` | `p_tenant_id, p_post_type, p_limit, p_offset` | 已发布公开内容数组（含 `id`, `publicId`, `slug`, `title`, `excerpt`, `publishedAt`） |
| `content_public_detail` | `p_tenant_id, p_post_type, p_slug`（承载 `public_id`） | 单条公开详情（含 `content`）或 `null` |
| `content_admin_list` | `p_tenant_id, p_post_type, p_status, p_limit, p_offset` | `{items, total}`，含状态与 `updatedAt` |
| `content_admin_get` | `p_tenant_id, p_public_id` | 单条管理详情（含 `content`, `meta`, `termIds`, `publicId`）或 `null` |
| `content_admin_upsert` | `p_tenant_id, p_post_id, p_post_type, p_slug, p_title, p_content, p_excerpt, p_status, p_visibility, p_term_ids` | `{id, publicId}`；`p_post_id > 0` 更新，否则新建；`p_term_ids` 为 term_taxonomy id 的 JSON 数组，只接受 `category`/`tag` 并整体替换关联、重算计数 |
| `content_admin_delete` / `content_admin_publish` | `p_tenant_id, p_post_id[, p_status]` | `{id}` / `{id}` |

全部函数为 `SECURITY DEFINER`、`SET search_path = pg_catalog, cbos`，撤销 `PUBLIC` 执行权并仅授予 `service_role`；增量迁移见 `packages/database/migrations/0016_content_public_id.sql`、`0017_public_detail_by_public_id.sql`、`0152_content_terms.sql`，全新建库最终态见 `packages/database/schema/0002_content_domain.sql` 与 `0005_content_rpc.sql`。迁移与 schema 必须保持同一最终态。

---

## 4. 内容类型

### 4.1 内置与保留键

| 类别 | 键 | 说明 |
|---|---|---|
| 内置 | `post`、`page` | `showUi: true`，可在 `/content` 下拉切换；`post` 支持 `title/editor/excerpt` + `category`，`page` 支持 `title/editor` |
| 内置不可见 | `menu`、`revision` | `showUi: false`，`menu` / `revision` 为保留键，禁止自定义注册覆盖 |

### 4.2 添加自定义内容类型

自定义内容类型由**运行时注册表** `cbos.post_type` 声明，不再在基座源码中写死。业务模块在自身 `database/migrations/` 中幂等写入定义（`tenant_id=1`），例如：

```sql
INSERT INTO cbos.post_type (tenant_id, type_key, definition)
VALUES (
    1,
    'product',
    '{
        "key": "product",
        "labels": {"singular": "产品", "plural": "产品列表", "menuName": "产品"},
        "isPublic": true,
        "showUi": true,
        "supports": ["title", "editor", "excerpt"],
        "taxonomies": ["category"],
        "capabilities": {"read": "content:read", "update": "content:update"}
    }'::jsonb
)
ON CONFLICT (tenant_id, type_key) DO UPDATE
SET definition = EXCLUDED.definition, updated_at = NOW();
```

内容云函数经 `post_type_list` RPC 读取后与内置 `post/page/menu/revision` 合并，`/content/admin/post-types` 返回全量、`/content/public/post-types` 仅返回 `isPublic: true` 项；所有内容读写端点先按合并注册表校验 `postType`，未注册返回 400。前端可经通用列表路由 `/content/type/:postType` 进入该类型列表，编辑页经 `/content/post/{publicId}?postType=<key>` 携带类型，保存后返回该通用列表路由。侧栏菜单仍按 CE-03 在数据库菜单表或模块 seed 中登记路径与权限码。

`PostTypeDefinition` 字段：

| 字段 | 类型 | 说明 |
|---|---|---|
| `key` | `string` | 必须匹配 `^[a-z][a-z0-9_]{0,63}$`，不得与内置键或保留键冲突，不得重复 |
| `labels` | `{singular, plural, menuName}` | 三项均不得为空 |
| `isPublic` | `boolean` | 是否经公开端点下发 |
| `showUi` | `boolean` | 是否在 `/content` 类型下拉中显示 |
| `supports` | `readonly PostSupport[]` | `title` / `editor` / `excerpt` / `thumbnail` / `custom-fields` / `page-attributes` |
| `taxonomies` | `readonly string[]` | 关联分类法名称 |
| `capabilities` | `{read, update}` | 权限码，取自 `content:read` / `content:update` |
| `rewriteSlug?` / `metaKeys?` | `string` / `readonly string[]` | 可选元数据 |

`definePostType` 与 `buildPostTypeRegistry` 在创建期校验键、保留键、标签非空与重复键，冲突时显式抛错，不静默去重。

### 4.3 自定义类型路由

自定义内容类型经 `/content/type/:postType` 通用列表路由进入（`apps/src/register/router.ts` 内置路由，权限 `content:read`）；列表页从路由参数读取类型，新建与编辑统一跳转 `/content/post/{publicId}?postType=<key>`，`usePostEditor` 对非内置类型保存/取消后返回 `/content/type/<key>`。侧栏入口仍需按 CE-03 在数据库菜单表登记路径与权限码。若业务模块需要独立列表路径，可在模块 `module.ts` 的 `routes` 中声明并自行渲染，但不得与内置路由重复。

---

## 5. 接口定义

### 5.1 公共约定

管理面端点由 `content` 云函数以 `POST` 提供，网关路径前缀 `/content`，请求头需 `Content-Type: application/json` 并携带 CloudBase Auth Bearer 令牌；公开 JSON 路由以 `GET` 提供，参数经查询串与路径段传递。统一响应包络为 V4 四字段：

```json
{ "code": "OK", "message": "", "result": {}, "requestId": "req-1" }
```

失败时 `result` 缺省，`code` 为业务错误码，`message` 为中文提示。

### 5.2 内容端点

公开 JSON 路由由 `content` 云函数的 `GET` 端点提供，网关在默认 HTTPSERVICE 域名下挂载 `/posts` 与 `/post`，开启路径透传（`EnablePathTransmission: true`，函数收到完整请求路径），并配置网关级限频 `QPSPolicy`（总 120 QPS、单 IP 30 QPS）：

| 端点 | 权限 | 请求字段 | 响应 `result` |
|---|---|---|---|
| `GET /posts` | 公开限流 + 租户 | 查询参数 `postType?`（默认 `post`）、`limit?`（1–100，默认 20）、`offset?`（默认 0） | `{items: PublicPostItem[]}` |
| `GET /post/:publicId` | 公开限流 + 租户 | 路径参数 `publicId`、查询参数 `postType?`（默认 `post`） | `{item: PublicPostDetail}` |
| `GET /post/:publicId/comment` | 公开限流 + 租户 | 路径参数 `publicId` | `{items: []}`（评论预留） |
| `/content/public/list` | 公开限流 + 租户 | `postType?`（默认 `post`）、`limit?`（1–100，默认 20）、`offset?`（默认 0） | `{items: PublicPostItem[]}` |
| `/content/public/detail` | 公开限流 + 租户 | `postType?`、`publicId` | `{item: PublicPostDetail}` |
| `/content/public/terms` | 公开限流 + 租户 | `taxonomy?`（默认 `category`） | `{items: TermItem[]}` |
| `/content/admin/list` | `content:read` | `postType?`、`status?`、`page?`（默认 1）、`pageSize?`（1–100，默认 100） | `{items: AdminPostItem[], total, page, pageSize}` |
| `/content/admin/get` | `content:read` | `publicId` | `{item: AdminPostDetail}` |
| `/content/admin/upsert` | `content:update` | `id?`、`postType?`、`slug`、`title`、`content?`、`excerpt?`、`termIds?`（默认 `[]`）、`status?`、`visibility?` | `{id, publicId}` |
| `/content/admin/delete` | `content:update` | `id` | `{id}` |
| `/content/admin/publish` | `content:update` | `id`、`status`（`draft` / `published`） | `{id, status}` |
| `/content/admin/post-types` | `content:read` | 空对象 | `{items: PostTypeDefinition[]}` |
| `/content/public/post-types` | 公开限流 + 租户 | 空对象 | `{items: PostTypeDefinition[]}`（仅 `isPublic`） |

`upsert` 与列表/详情/查询的 `postType` 必须命中「内置类型 + `cbos.post_type` 注册表」合并结果，未注册返回 400 `PARAMS_INVALID`（文案「内容类型未注册」）；`slug` 与 `title` 非空；`termIds` 只允许正整数且不得超过 100 项，保存时整体替换内容的分类/标签关联；`content_admin_get` 与 `content_public_detail` 均按 `publicId` 查询，详情不存在返回 404。

### 5.3 错误码

| HTTP 状态 | code | 说明 |
|---|---|---|
| 400 | `PARAMS_INVALID` | zod 校验失败，附首个非法字段名 |
| 400 | `BAD_REQUEST` | 请求体不合法 |
| 401 | `AUTH_MISSING` | 缺少访问凭据 |
| 403 | `AUTH_FORBIDDEN` | 权限不足或来源不在白名单 |
| 404 | `NOT_FOUND` | 内容不存在（文案「内容不存在」） |
| 405 | `METHOD_NOT_ALLOWED` | 请求方法不被该路径允许 |
| 413 | `PAYLOAD_TOO_LARGE` | 请求体过大 |
| 415 | `CONTENT_TYPE_INVALID` | 请求必须使用 `application/json` |
| 429 | `RATE_LIMITED` | 请求过于频繁 |
| 500 | `INTERNAL_ERROR` | 未识别异常，固定文案「内容服务异常」，不回显数据库错误 |

守卫链顺序：管理面为「来源 → JSON → 公开限流 → 会话权限 → 身份限流 → 租户」；公开面为「公开限流 → 租户」。

---

## 6. 前端路由与编辑链路

管理路由挂在 `AppLayout` 下并校验 `content:read`；公开内容通过上文 `GET /posts`、`GET /post/:publicId`、`GET /post/:publicId/comment` 接口返回 JSON，不设前端页面：

| 路由 | 页面 | 权限 | 说明 |
|---|---|---|---|
| `/content` | `ContentPage.tsx` | `content:read` | 类型下拉、分页列表、发布/下线、删除、新建与编辑跳转 |
| `/content/post/create` | `PostEditorPage.tsx` | `content:read` | 新建态，不查详情；提交走 `contentAdminService.upsert` |
| `/content/post/:publicId` | `PostEditorPage.tsx` | `content:read` | 编辑态，按 `publicId` 读取详情并回写 |

`RichTextEditor.tsx` 以 `MarkdownEditor` + `createLocalHost` 桥接受控 `value`/`onChange`：

- `options.path = 'content/post.md'` 为非空不透明路径，供 `useEditorDocument` 判定快照就绪；`syncDebounceMs: 0` 保证输入即时回写表单。
- `options.toolbar` 仅保留本地可用项，宿主声明空能力集，关闭 AI、批注、上传等扩展入口。
- 插图复用 `useMediaPicker` 的 `onRequestImage` 契约，选中 URL 后经 `host.emit({ kind: 'insert', payload: { image: { src, alt } } })` 插入图片节点并回写为 Markdown 图片语法。
- `@baiwanyi/mdeditor` 通过 pnpm workspace 以 `workspace:*` 引入，样式单独引入 `@baiwanyi/mdeditor/styles.css`。

---

## 7. 权限与安全

| 机制 | 实现 |
|---|---|
| Bearer 身份与权限 | 管理端点由 `createSessionGuard` 经 Bearer 身份解析校验权限码；`requestWithTenant` 不向请求体透传客户端伪造的 `tenantId` |
| 租户隔离 | `createTenantGuard` 注入服务端 `tenantId`；所有 RPC 以 `p_tenant_id` 过滤；核心表 FORCE RLS |
| 输入校验 | `routes/fields.ts` 的 `parseBody` 与管理面 schema 归一为 400；`routes/posts.ts` 的查询参数 zod 校验与框架路径参数安全校验同样归一为 400 |
| 网关与 CORS 防护 | `/posts`、`/post` 的 `QPSPolicy` 限总 120 QPS、单 IP 30 QPS；CORS 响应头由网关按环境安全域名单点输出，云函数不重复注入，避免同名头合并导致浏览器拒绝 |
| DTO 白名单 | `lib/rpc.ts` 的 `toPublicItem` / `toAdminItem` / `toAdminDetail` 逐字段装配，不直接返回数据库行 |
| SQL 安全 | 全部经 `RdbService.rpc(fn, args)` 命名参数调用，不拼接 SQL |
| 错误暴露 | 未识别异常固定为 500「内容服务异常」，生产不回显堆栈 |
| 正文渲染 | 正文为 Markdown 原文，前端不通过 `dangerouslySetInnerHTML` 渲染用户输入；生产 CSP 限制 `script-src 'self'` 与图片域名白名单 |

---

## 8. 代码索引

| 模块 | 路径 |
|---|---|
| 内容契约与类型目录 | `packages/contracts/content.ts`、`packages/contracts/post-type.ts` |
| 类型注册表 | `packages/register/post-types.ts`、`packages/register/define-post-type.ts` |
| 数据库最终态与迁移 | `packages/database/schema/0002_content_domain.sql`、`0005_content_rpc.sql`、`packages/database/migrations/0016_content_public_id.sql`、`0017_public_detail_by_public_id.sql` |
| 云函数 RPC 与路由 | `cloudfunctions/content/lib/rpc.ts`、`routes/{public,posts,admin,post-types,fields,shared}.ts`、`lib/response.ts`、`middleware/guards.ts` |
| 前端服务与页面 | `apps/src/services/content.service.ts`、`apps/src/register/router.ts`、`apps/src/pages/Content/` |
| 单元测试 | `__tests__/content.test.ts`、`__tests__/useRegister.test.ts` |

---

## 9. 验证结果

| 项目 | 结果 |
|---|---|
| `pnpm run typecheck` | 通过 |
| `pnpm exec eslint`（改动范围） | 通过 |
| `pnpm run test` | 35 个测试文件、368 项测试全部通过 |
| `pnpm run build` | 通过 |
| `pnpm run cloudbase:deploy -- --only content` | 通过，路由保持 |
| `GET /posts?postType=menu&limit=2&offset=0` | 200，V4 JSON 包络含 `result.items` |
| `GET /post/:publicId?postType=menu` | 200，V4 JSON 包络含 `result.item` |
| `GET /post/:publicId/comment` | 200，V4 JSON 包络含 `result.items: []` |
| `GET /posts?limit=abc` / `GET /post/not-found-id` | 400 `PARAMS_INVALID` / 404 `NOT_FOUND` |
| 白名单 Origin / 非白名单 Origin / OPTIONS 预检 | 回显精确来源 / 无 `Access-Control-Allow-Origin` / 204 并放行 `GET` |
