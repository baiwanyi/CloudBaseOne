# 静态站点管理模块方案（Static Site）

| 元数据 | 值 |
|---|---|
| 状态 | 生效 |
| 版本 | 5.0.0 |
| 日期 | 2026-12-25 |
| 范围 | `docs/`、`packages/contracts/static-site.ts`、`packages/database/{schema,migrations,seeds}/`、`cloudfunctions/content/`、`apps/src/pages/Content/Sites/`、`apps/src/services/static-site.service.ts`、`apps/src/register/router.ts` |
| 事实来源 | 云存储桶（COS）与 CDN 能力依据云开发存储 SDK 与腾讯云 COS/CDN 文档；项目现状以生效代码为准 |
| 参考 | [`framework.md`](./framework.md)、[`media.md`](./media.md)、[`guide-custom-module.md`](./guide-custom-module.md)、`e:/Projects/webian-merchant-cloudbase/docs/04-端与场景方案/Web端方案.md`、Netlify Deploy Overview、Astro Content Collections、Eleventy Data Cascade / Pagination |

### 变更记录

| 版本 | 变更摘要 |
|---|---|
| 1.0.0 | 初稿：基于云开发静态托管设计多站点管理模块 |
| 2.0.0 | 调整为云存储（COS）桶 + CDN + 独立域名、当前单站点；新增站点模板、内容关联、页面独立上传与 `/p/{publicId}` |
| 2.1.0 | 补充 HTML 生成实现细节（Markdown 转 HTML、占位符渲染） |
| 3.0.0 | 核心链路调整为「模板渲染生成 HTML 站点」，新增站点生成任务（预览/发布/回滚/快照） |
| 4.0.0 | **完整审计与优化**（见附录 A）：修复预览链接隔离、独立上传页面回滚丢失、增量渲染快照一致性、发布失败补偿与 P1 原子切换、内容下架时效、首页/404 平台配置矩阵、模板资源保护、slug 安全约束；补充模板预检、内置示例模板包、分页与 SEO/sitemap/robots、CSP 与模板脚本约束、错误码字典、容量与清理策略 |
| 5.0.0 | **并入内容管理默认模块**：前端站点列表与详情迁入 `apps/src/pages/Content/Sites/`，站点页签并入 `/content`；契约、SQL、权限种子与云函数全量并入框架底座 `packages/contracts`、`packages/database`、`cloudfunctions/content`，端点统一 `/content/sites/*`，移除独立扩展模块与菜单项 |
| 6.0.0 | **单站点收敛**：移除站点列表/创建/删除端点与 RPC（`site_list`/`site_delete`），`site_get` 改为按租户读取唯一站点，`/content/sites/current` 缺失时自动以 `slug=main` 初始化；数据库增加租户内 active 站点唯一索引并清空存量站点数据；前端收敛为 `/site` 单页四页签（缓存记录、站点配置、模板设置、内容关联） |

> 本文「必须 / 禁止 / 应当 / 可以」按 RFC 2119 语义解释。云存储桶类型、自定义域名接入方式、CDN 回源与刷新权限在准备阶段必须以当前环境实测结果为准。

---

## 1. 概述

### 1.1 已确认前提

| 项 | 结论 |
|---|---|
| 核心需求 | **模板渲染生成 HTML 页面**：站点模板包 + 站点设置 + 内容数据 → 服务端渲染 → 静态 HTML 页面写入云存储桶，经独立域名访问 |
| 部署目标 | 云存储（COS）桶 + CDN，非云开发静态托管桶，不引入 `@cloudbase/manager-node` hosting |
| 站点数量 | 当前只使用一个站点；模型保留 `site_id`，按单站点交付与验收 |
| 独立域名 | 站点要求独立域名根路径（`https://<站点域名>/`） |
| 页面独立上传 | 保留：页面（`post_type=page`）可独立上传 HTML/资源包，通过 `/p/{publicId}` 访问，与模板生成结果互斥 |
| 密钥 | 日常读写使用环境级 `CLOUDBASE_APIKEY`；账号级 `CLOUDBASE_SECRET_ID/KEY` 仅用于管理面（域名/CDN 接入、缓存刷新、P1 原子切换），最小权限专用子账号 |
| P0 范围 | 按 P0 上限交付（模板包大小、生成页面数、输出总量可配置，以实测标定） |
| P1 | 原子切换、异步生成任务与分页、CI 部署令牌、域名自助绑定/证书、CDN 刷新、页面版本历史与 RSS |

### 1.2 目标与核心链路

```mermaid
flowchart LR
    TPL["站点模板包<br/>template.json + *.html + assets"] --> PRE["激活预检<br/>语法/变量/试渲染"]
    PRE --> GEN["站点生成器<br/>模板渲染 + Markdown 转 HTML"]
    DATA["站点设置 + 已关联文章/页面<br/>（cbos.posts / static_sites）"] --> GEN
    GEN --> SNAP["私有前缀快照<br/>builds/（含独立上传页面副本）"]
    SNAP --> PREVIEW["私有前缀预览<br/>签名 URL 全链接替换"]
    PREVIEW -->|"确认发布"| PUB["发布至站点公开前缀<br/>差异对比 → 写入 → 清理/失败补偿"]
    PUB --> DOMAIN["独立域名 + CDN"]
    SNAP --> ROLL["回滚<br/>从历史快照重放"]
```

- 后台维护站点模板（上传/激活模板包、配置站点变量与路径规则）；
- 后台一键**生成站点**：渲染首页、文章列表、文章详情、页面详情、404 以及 `sitemap.xml`/`robots.txt`，写入私有前缀快照并生成可访问的预览链接；确认后按差异发布到站点公开前缀；
- 文章/页面在内容管理维护并关联到站点后，可单条增量生成对应页面，或全站重新生成；
- 页面支持独立上传 HTML 覆盖模板生成结果，通过 `/p/{publicId}` 访问；
- 每次生成保留完整快照（含独立上传页面），支持一键回滚到历史版本。

### 1.3 关键设计决策

| 决策项 | 结论 | 理由 |
|---|---|---|
| HTML 来源 | 站点页面**由服务端模板渲染生成**，不以上传构建产物为主；页面独立上传仅覆盖单个页面 | 模板包即站点代码全部来源，后台直接维护模板与内容 |
| 承载介质 | 直接使用 CloudBase 默认云存储桶（`cms`），按 `public/` 与 `private/` 前缀隔离；无需新建桶或配置桶名 | 与媒体库共用同一 CloudBase 云存储，站点删除只清理本站点前缀 |
| 私有数据 | 生成快照、预览快照、模板包、页面独立上传源包写 `private/`，仅通过签名 URL 访问 | 不提供公开访问入口，与站点公开前缀分离 |
| 存储访问层 | 统一经 `@cloudsdkone` `BucketStorageService`（`upload` 支持 `contentType`/`upsert`，含 `download`/`copy`/`remove`/`listPaths`/`createSignedUploadUrl`/`getPublicUrl`/`createBucket`） | 复用既有封装与 `CLOUDBASE_APIKEY`，不新增存储 SDK |
| 内容权威源 | 复用 `cbos.posts`（`post_type='post' | 'page'`，不可变 `public_id`），正文为 Markdown 原文 | 与内容模块、`/content/public/*` 及 `/p/{publicId}` 一致 |
| 模板引擎 | 自研**白名单占位符 + 受限区块语法**渲染器（纯函数，无代码执行）；激活前做语法预检与试渲染 | 支持首页/列表循环与条件，同时避免 SSTI 与密钥泄露 |
| 页面路径 | 页面固定 `/p/{publicId}`；文章默认 `/posts/{slug}`（可配 `/article/{publicId}`）；首页 `/`；文章列表 `/archive`；404 `/404.html` | 内容页为无尾斜杠单对象，精确命中；首页用 `index.html` 配合 CDN 索引/回源重写 |
| 独立页面 | `static_site_contents.mode='upload'` 时由上传 HTML 覆盖 `p/{publicId}`，全站生成与快照均保留其副本 | 不被全站生成覆盖，回滚不丢失 |
| 生成与发布 | 生成 → 私有前缀快照 → 签名预览 → 差异发布（先新后旧）→ 失败自动补偿回滚；P1 通过 CDN 回源指针实现原子切换 | 参考 Netlify atomic deploy；P0 无 CDN 写权限时用补偿式恢复，P1 消除不一致窗口 |
| 独立域名 | 站点记录 `domain`、`domain_status`、`cdn_domain`；域名接入在准备阶段完成，P1 提供后台自助绑定 | 域名需备案与证书，接入 API 依赖账号级权限 |
| 权限 | `site:read`、`site:update`；生成、发布、模板、关联与上传均需 `site:update` | 沿用 `<域>:<动作>` 约定 |

### 1.4 非目标

- 不在后台拉取 Git 仓库或执行站点工程构建；模板包即站点代码的全部来源；
- 不提供在线 HTML/CSS 代码编辑器，模板以 zip 包上传并版本化；
- 不做多站点共享域名（当前单站点，多站点为后续扩展）；
- 不自动申请/上传 SSL 证书、不代办备案与 DNS 解析；
- 不承诺发布后 CDN 立即生效（存在分钟级缓存延迟，P1 接刷新）。

### 1.5 术语

| 术语 | 含义 |
|---|---|
| 站点 | 一条 `static_sites` 记录，对应一个专用公有桶、独立域名、激活模板与生成历史 |
| 模板包 | 包含 `template.json`、页面模板（`index.html`/`archive.html`/`post.html`/`page.html`/`404.html`）、`partials/` 与 `assets/` 的 zip |
| 生成（build） | 一次全站或增量渲染，产出页面清单与完整 HTML 快照（`static_site_builds`） |
| 预览快照 | 生成后写入私有前缀的页面副本，通过签名 URL 全链接替换供管理员确认 |
| 内容关联 | `static_site_contents`：文章/页面与站点的关联、模式与生成状态 |
| 独立页面 | `mode='upload'` 的页面，由上传 HTML 覆盖模板生成结果 |
| 差异发布 | 将本次生成清单与当前线上 build 清单对比，仅上传新增/变更对象并删除冗余对象 |

---

## 2. 平台事实、成熟案例与承载方案

### 2.1 云存储（COS）与 CDN 能力边界

| 事实 | 对方案的影响 |
|---|---|
| 云存储桶按对象键精确访问；目录索引、错误文档、重定向依赖 COS 静态网站或 CDN 规则 | 首页 `/` 需按 §8 配置索引/回源重写；内容页采用无尾斜杠单对象，仍需在准备阶段实测 CDN 对无扩展名路径的行为 |
| **腾讯云 CDN 配置 COS 源时，源站地址分为默认域名、静态网站域名、全球加速域名；若桶已开启静态网站配置，必须使用静态网站域名作为源站地址，否则静态网站配置失效** | 决定首页/404 的实现路径：专用桶开启 COS 静态网站配置（若平台允许）→ 选静态网站域名；否则用 CDN「回源 URL 重写」把 `/` 指向 `/index.html`、错误页指向 `/404.html`（见 §8 矩阵） |
| 腾讯云 CDN 支持「回源 URL 重写」（前缀/全路径匹配、`*` 与 `$n` 捕获、单域名最多 100 条、底部优先级高） | P1 原子切换可用单条重写规则把站点根重写到 `releases/<buildId>/$1`，新版本全部上传并校验后再切换指针 |
| 云存储桶为公有读时任意对象可被直接访问 | 生成快照、预览快照、模板包、页面上传包必须放私有前缀 |
| `BucketStorageService.upload` 支持 `contentType`/`upsert`；支持 `download`/`copy`/`remove`/`listPaths`/`createSignedUploadUrl`/`getPublicUrl`/`createBucket`/`listBuckets`；`listPaths` 默认单次上限 1000 并暴露 `isTruncated` | 服务端生成 HTML 时显式写 `text/html; charset=utf-8`；清理任务须处理 `isTruncated` 循环分页 |
| 云存储公开访问经桶的 CDN 域名（`getPublicUrl`） | 记录 `cdn_domain` 作为独立域名生效前的回退地址 |
| 独立域名访问需 CDN 自定义域名 + 回源到桶，域名需 ICP 备案且有有效证书 | 列为准备阶段前置；接入后配置 CSP/HSTS/X-Frame-Options/Referrer-Policy/X-Content-Type-Options |
| CDN 存在缓存延迟；刷新需 CDN 权限（账号级密钥） | P0 提示延迟；P1 接刷新 API（`PurgeUrlsCache`/`PurgePathCache`，以实际产品为准） |
| 站点公开前缀与媒体桶 `cms` 分离 | 生成、清理只作用于站点公开前缀，不触碰媒体对象 |

### 2.2 成熟案例对照与取舍

| 案例与机制 | 可借鉴点 | 本方案落地 |
|---|---|---|
| **Netlify Atomic Deploys**：新 deploy 全部上传完成后才切换线上；Deploy Preview 独立 URL + `X-Robots-Tag: noindex`；失败 deploy 不发布 | 发布一致性与先预览后上线 | P0 采用「私有前缀快照 + 签名预览 + 差异发布 + 失败自动补偿回滚」；P1 用 CDN 回源指针做真正原子切换与独立预览域名；失败不静默宣称成功 |
| **Astro Content Collections**：构建期 `loader + schema` 校验数据、`getStaticPaths()` 生成静态路由、内建 sitemap/RSS/OG/canonical | 数据契约前置校验与 SEO 配套 | 模板包 `manifest` 声明 `schemaVersion`/`requiredVars`，激活时预检与试渲染；P0 自动生成 `sitemap.xml`/`robots.txt` 与 SEO 变量 |
| **Eleventy Data Cascade / Pagination / Collections**：数据分层合并、按集合分页生成多个页面、提供上一页/下一页导航 | 列表分页与数据优先级 | 定义数据作用域优先级（计算字段 > 页面内容 > 集合数据 > 站点设置）；P1 按 `pagination.*` 生成 `/archive`、`/archive/2`…；分类/标签复用 `cbos.terms` 列 P1 |
| **CloudBase Web 端方案（参考文档）**：COS 静态网站 + CDN 安全响应头、404 回退 `index.html`、预渲染路径清单 | 与本项目同平台部署形态 | §8 域名准备清单、§4 页面清单与预渲染路径同源管理；内容渲染不将数据库凭据带入产物 |

### 2.3 网络拓扑

```mermaid
flowchart LR
    U["访客浏览器<br/>https://&lt;站点独立域名&gt;/"] --> CDN["CDN（自定义域名 + 证书 + 安全响应头）"]
    CDN --> B1[("CloudBase 云存储 cms<br/>public/index.html / archive / posts/ / p/ / 404.html / theme/")]
    ADM["后台管理（React）"] --> API["云函数 /content/sites"]
    API --> B2[("CloudBase 云存储 cms<br/>private/builds/ / previews/ / templates/ / pages-releases/")]
    API --> B1
    API --> PG[("PostgreSQL cbos<br/>static_site_*")]
```

- 独立域名根 → CDN 回源重写 → `public/`：`/` 返回 `index.html`，`/archive` 返回文章列表页，`/posts/<slug>` 与 `/p/<publicId>` 为内容 HTML 对象，`/theme/<templateId>/...` 为模板资源；
- 公开与私有对象同处 CloudBase 默认云存储桶，仅以 `public/` 与 `private/` 前缀区分；私有对象仅签发短期访问 URL，不提供公开入口。

### 2.4 复用边界

| 能力 | 来源 | 决策 |
|---|---|---|
| Bearer 身份鉴权、权限守卫、限流、V4 包络、日志 sink | `cloudfunctions/{content,product}`、`cloudfunctionone/runtime`、`@packages/fn` | 直接复用 |
| 云存储对象读写、预签名上传、Content-Type、列举与删除 | `cloudsdkone` `BucketStorageService`、`assertPathInPrefix` | 直接复用，不新增工具函数 |
| 预签名上传链路 | `cloudfunctions/content/routes/media.ts` | 复用流程，不复用媒体策略（仅图片、10MB） |
| 文章/页面与 Markdown 原文 | `cbos.posts`、内容管理 Markdown 编辑器（`@baiwanyi/mdeditor`） | 直接复用，`public_id` 为 `/p/{publicId}` 的权威标识 |
| Markdown 解析栈 | 云函数使用的 `unified` + `remark-parse` + `remark-gfm` + `remark-rehype` + `rehype-stringify` | 服务端复用同一栈（正式稳定版，声明到云函数依赖），保证内容管理与站点渲染语义一致 |
| 页面/后台 UI 约定 | `apps/src/pages/Uploads/`、`guide-page-module.md` | 复用页面分层 |

---

## 3. 数据模型

### 3.1 PostgreSQL 表（schema `cbos`）

全部表含 `tenant_id TEXT NOT NULL`（当前 `default`）并启用租户 RLS（`current_setting('app.tenant_id', true)`）。静态站点已并入内容管理默认模块，SQL 统一归属框架底座：全新建库最终态 `packages/database/schema/0007_static_sites_domain.sql` 与 `0008_static_sites_rpc.sql`，增量迁移 `packages/database/migrations/0037_static_sites_domain.sql` 与 `0038_static_sites_rpc.sql`（编号接续全局最大值，schema 与 migrations 同步）。

**`cbos.static_sites`**

| 字段 | 类型 | 约束/说明 |
|---|---|---|
| `id` / `tenant_id` |  | 主键、租户 |
| `slug` | `TEXT` | `^[a-z][a-z0-9-]{1,30}$`，`UNIQUE (tenant_id, slug)`；当前单站点默认 `main`，创建后不可修改 |
| `name` / `description` | `TEXT` | 展示信息 |
| `status` | `TEXT` | `active` / `deleted` |
| `bucket` / `private_bucket` | `TEXT` | 站点公开前缀 ID / 私有前缀 ID |
| `domain` / `domain_status` / `cdn_domain` | `TEXT` | 独立域名、状态（`pending`/`verifying`/`active`/`failed`）、云存储公开域名 |
| `settings` | `JSONB` | 站点变量（`title`/`description`/`logo`/`menu`/`footer`/`ogImage` 白名单键）、`postPath`（`/posts/{slug}` 或 `/article/{publicId}`）、`allowRawHtml`（默认 `false`）、`robotsDisallow`、保留路径 |
| `active_template_id` / `current_build_id` | `BIGINT` | 当前激活模板、当前线上生成版本 |
| `created_by` / `created_at` / `updated_at` / `deleted_at` |  | 审计字段 |

**`cbos.static_site_templates`**（模板版本）

| 字段 | 说明 |
|---|---|
| `id` / `tenant_id` | 主键与归属 |
| `name` / `version` | 模板名与版本，`UNIQUE (tenant_id, name, version)` |
| `package_key` / `checksum` | 私有前缀模板包对象键与校验和 |
| `manifest` | `JSONB`：`schemaVersion`（当前 `1`）、`pages` 映射（index/archive/post/page/notFound）、`requiredVars`、`assets` 前缀、默认变量 |
| `published_prefix` / `published_files` | 激活后模板资源发布到站点公开前缀 `theme/<templateId>/` 的前缀与清单 |
| `status` | `inactive` / `active` / `superseded` / `deleted` |
| `created_by` / `created_at` / `activated_at` | 审计字段 |

**`cbos.static_site_builds`**（站点生成记录）

| 字段 | 说明 |
|---|---|
| `id` / `tenant_id` | 主键与归属 |
| `status` | `generating` / `previewed` / `publishing` / `published` / `failed` / `needs_manual_recovery` / `superseded` |
| `source` / `source_build_id` | `generate` / `rollback` 及回滚来源 |
| `template_id` / `settings_snapshot` | 本次生成采用的模板版本与站点设置快照（`JSONB`）；模板资源依赖按 `template_id` 受保护 |
| `snapshot_prefix` | 私有前缀快照目录 `builds/<buildId>/`（含全部生成页面与独立上传页面副本） |
| `preview_prefix` | 私有前缀预览目录 `previews/<buildId>/`（确认发布或签名过期后清理） |
| `page_count` / `total_bytes` | 页面数与输出总字节 |
| `diff_summary` | `JSONB`：相对当前线上 build 的新增/修改/删除路径摘要 |
| `error_code` / `error_message` | 失败摘要（禁止堆栈与凭据） |
| `created_by` / `created_at` / `published_at` | 审计字段 |

约束：同站点仅允许一个进行中的生成/发布（部分唯一索引 `status IN ('generating','previewed','publishing')`）；增量渲染在前台事务中持有同一状态锁。

**`cbos.static_site_build_pages`**（生成页面清单）

| 字段 | 说明 |
|---|---|
| `id` / `tenant_id` / `build_id` | 主键、租户、FK 级联 |
| `path` / `object_key` | 访问路径（如 `/`、`/archive`、`/posts/<slug>`、`/p/<publicId>`、`/404.html`、`/sitemap.xml`、`/robots.txt`）与站点公开前缀对象键 |
| `size_bytes` / `checksum` | 页面大小与摘要 |
| `source` | `generated`（模板渲染）/ `uploaded`（独立上传页面，纳入清单与快照但不覆盖） |
| `content_id` | 可空，关联 `cbos.posts.id` |

约束：`UNIQUE (build_id, path)`；索引 `(build_id, object_key)`。

**`cbos.static_site_contents`**（文章/页面与站点关联及生成状态）

| 字段 | 说明 |
|---|---|
| `id` / `tenant_id` | 主键与归属 |
| `post_id` | `BIGINT REFERENCES cbos.posts(id) ON DELETE CASCADE` |
| `public_id` | 冗余 `cbos.posts.public_id`，非空 |
| `content_type` | `post` / `page` |
| `mode` | `template`（由站点生成） / `upload`（独立上传页面覆盖） |
| `status` | `linked` / `published` / `failed` / `unpublished` / `stale`（P1 待生成标记） |
| `path` / `object_key` | 页面访问路径与对象键 |
| `rendered_hash` | 内容 + 模板 + 站点设置的摘要，增量渲染幂等跳过 |
| `rendered_files` | `JSONB`：该内容上次生成/上传写入的站点公开前缀对象清单（`path`/`size`/`content_type`） |
| `source_package_key` | 独立上传最近源包对象键（私有前缀，P1 回滚用） |
| `error_code` / `error_message` | 失败摘要 |
| `rendered_by` / `rendered_at` | 操作者与时间 |
| `created_at` / `updated_at` | 时间 |

约束：`UNIQUE (site_id, post_id)`、`UNIQUE (site_id, path)`；索引 `(site_id, status, updated_at DESC)`。

### 3.2 迁移与种子

| 文件 | 内容 |
|---|---|
| `packages/database/schema/0007_static_sites_domain.sql`、`migrations/0037_static_sites_domain.sql` | 五张表、索引、部分唯一索引、RLS 策略 |
| `packages/database/schema/0008_static_sites_rpc.sql`、`migrations/0038_static_sites_rpc.sql` | 站点域参数化 RPC（SECURITY DEFINER） |
| `packages/database/seeds/0003_static_sites_permissions.sql` | 新增 `site:read`、`site:update` 并同步 `admin` 角色权限清单；站点入口现作为独立菜单 `/sites` 归属于「内容管理」分组 |

---

## 4. 对象键、访问路径与数据作用域

### 4.1 路径规范

| 页面 | 访问 URL | 站点公开前缀对象键 | 模板文件与数据源 |
|---|---|---|---|
| 首页 | `/` | `index.html` | `index.html` + 站点变量 + 最新已关联文章/页面列表 |
| 文章列表 | `/archive`（P1 分页 `/archive/2`…） | `archive` | `archive.html` + 已关联文章列表 |
| 文章详情 | `/posts/<slug>`（默认）或 `/article/<publicId>` | `posts/<slug>` 或 `article/<publicId>` | `post.html` + 单篇文章 |
| 页面详情 | `/p/<publicId>` | `p/<publicId>` | `page.html` + 单个页面；或独立上传 HTML 覆盖 |
| 404 页面 | `/404.html` | `404.html` | `404.html`（可选，缺省由 CDN/桶默认错误页处理） |
| 站点地图/爬虫 | `/sitemap.xml`、`/robots.txt` | `sitemap.xml`、`robots.txt` | 生成器按页面清单自动产出，无需模板 |
| 模板资源 | `/theme/<templateId>/<path>` | `theme/<templateId>/<path>` | 模板包 `assets/` 与 `partials/` 依赖的资源 |

规则：

- **首页是唯一使用 `index.html` 的路径**（依赖 CDN/桶索引或回源重写配置）；其余页面均为无尾斜杠单对象，精确命中；
- 页面独立上传主 HTML 写 `p/{publicId}`，资源写 `p/{publicId}/...`；HTML 内资源须用 `/p/{publicId}/...` 绝对路径，或上传时勾选注入 `<base href="/p/{publicId}/">`（有锚点影响，UI 提示）；
- 模板引用模板资源使用 `{{assetBase}}`（`/theme/<templateId>/`）；模板 HTML 不得依赖相对路径；
- 保留路径：`p/`、`posts/`、`article/`、`archive` 由生成器管理；模板包 `assets/` 只能发布到 `theme/<templateId>/`，禁止写保留路径；
- 所有对象键须经路径校验：相对路径、按段白名单（字母、数字、`._@+~-`）、禁止 `..`、反斜杠、控制字符、空段、以 `.` 开头；不允许路径大小写冲突（转小写后去重检测）；
- **内容 slug 安全约束**：内容模块保存时校验 `slug` 为 1-80 位纯数字（`cloudfunctions/content/routes/fields.ts`），同租户同类型重复返回 409 `SLUG_CONFLICT`；关联或生成时仍按 `^[a-z0-9][a-z0-9-_]{0,79}$` 校验文章 slug（纯数字天然满足），历史数据中的非数字 slug 非法时报 `SITE_CONTENT_SLUG_INVALID` 并提示修改内容 slug（不自动转写，避免路径与内容编辑态不一致）；页面路径使用 UUID `publicId`，天然安全。

### 4.2 数据作用域与优先级（参考 Eleventy Data Cascade）

- **列表数据来源**：首页与文章列表只包含**已关联到本站点**且 `status='published'`、`visibility='public'` 的内容，按 `published_at DESC, id DESC` 排序；不关联的内容不会出现在列表，也不会生成详情页；
- **数据合并优先级**（高 → 低）：计算字段（`url`、`canonicalUrl`、`seoDescription`、`assetBase`、`contentUrlBase`）> 当前页面内容字段 > 集合列表数据（`posts`/`pages`/`menu`）> 站点变量（`site.*`）> 模板 `manifest` 默认值；
- 列表项字段白名单：`this.title`、`this.excerpt`、`this.url`、`this.publishedAt`、`this.slug`、`this.publicId`；
- 正文图片来自媒体 CDN（`VITE_FILE_DOMAIN`），不复制到站点公开前缀；CSP `img-src` 需放行该域名。

---

## 5. 站点模板与 HTML 生成实现

### 5.1 模板包与内置模板

上传模板包（zip，私有前缀 `private/templates/<timestamp>-<rand>.zip`）结构：

```text
template/
├─ template.json          # { schemaVersion: 1, name, version, pages, requiredVars, assets: "assets/" }
├─ index.html             # 首页模板（必需）
├─ archive.html           # 文章列表模板（可选；缺省不生成 /archive）
├─ post.html              # 文章详情模板（发布文章时必需）
├─ page.html              # 页面详情模板（发布页面时必需）
├─ 404.html               # 404 模板（可选）
├─ partials/              # 可选，供 {{> partials/header}} 引用
└─ assets/                # CSS/JS/图片，激活时发布到 theme/<templateId>/
```

- **内置模板**：源目录位于 `public/templates/<name>/`（与上传模板包同结构，另含面板展示用 `preview.jpg`），随 `content` 云函数产物部署（`function.config.ts` 的 `assets` 声明，运行时经 `process.cwd()/public/templates` 直读，不走 zip 打包上传）：
  - **晴昼（qingzhou）**：`public/templates/qingzhou/`，设计参照 WordPress 官方 `WordPress/twentytwentyfive` 的 `theme.json`、页眉/页脚/查询循环 pattern 与模板结构，含五类模板、`partials/`、`assets/style.css` 与 Manrope/Fira Code 变量字体；
  - **素笺（sujian）**：`public/templates/sujian/`，设计参照 WordPress 官方 `WordPress/twentytwentyfour` 的 `theme.json`（Inter + Cardo 字体体系、暖中性色板、620px/1280px 栏宽、小圆角按钮与引用块）及 `banner-hero`、`posts-grid-2-col`、`footer-colophon-3-col` 等 pattern；字体以等效系统字体栈实现；
- 模板面板用 Item 卡片列出内置模板（预览图取 `/templates/<name>/preview.jpg`），点击即调用 `/content/sites/templates/activate-builtin`：后端直读函数产物目录完成预检、登记记录（`package_key` 记 `builtin/<name>`）、发布 `assets/` 并激活；页面另保留「上传模板包」入口用于外部模板；
- 模板包与内置目录按 §9 规则校验（路径、扩展名白名单、大小/文件数上限、zip 炸弹、禁止服务端脚本与符号链接、禁止内联 `<script>` 与 `on*=` 事件属性）；
- **激活预检**（参考 Astro schema 校验）：`templates/activate` 与 `templates/activate-builtin` 必须完成三步，任一失败拒绝激活并返回预检报告：
  1. `manifest` 校验：`schemaVersion=1`、`pages` 路径白名单、`requiredVars` 属于已知变量集合；
  2. 词法校验：扫描全部 `.html` 中的占位符、区块与局部模板，未知变量/块/递归/越界路径报错；
  3. 样例试渲染：用构造的样例上下文（含转义字符与 Markdown 正文）渲染每类模板，确保无异常；
- `requiredVars` 校验时站点设置为空先回退模板 `defaults`，再回退 `site_*` 系统配置（`title`/`site.title`→`site_appname`、`description`/`site.description`→`site_description`、`keywords`/`site.keywords`→`site_keywords`、`author`/`site.author`→`site_author`），三者均空才判失败；渲染数据的 `title`/`description`/`keywords`/`author` 空值同样按此回退；
- 激活：预检通过后发布 `assets/` 到站点公开前缀 `theme/<templateId>/...`，写入 `published_files`，更新 `active_template_id` 与 `status`；内置模板渲染时直读目录文件，上传模板仍从私有桶下载 zip 校验解包；
- **模板资源保护**：任何 `static_site_builds` 引用的 `template_id` 对应的 `published_files` 禁止清理（历史快照回滚依赖它）；仅当无历史 build 引用且模板已删除时可清理；
- 模板切换不自动刷新已发布页面，管理员执行「生成站点」后生效。

### 5.2 模板语法（受限、无代码执行）

由 `cloudfunctions/content/lib/sites/html-renderer.ts` 纯函数实现，输入模板文本与数据上下文，输出 HTML。

| 语法 | 行为 |
|---|---|
| `{{var}}` | 变量值 HTML 转义（`& < > " '`）；用于文本、属性与链接 |
| `{{{content}}}`（别名 `{{{bodyHtml}}}`） | **唯一**原样输出变量：Markdown 正文转换后的 HTML；其他三重花括号变量一律拒绝 |
| `{{#each posts}}…{{/each}}` | 白名单集合循环（仅 `posts`、`pages`、`menu`），块内用 `{{this.title}}`、`{{this.url}}`、`{{this.excerpt}}` 等白名单字段；嵌套循环禁止 |
| `{{#if hasPosts}}…{{/if}}` | 简单布尔条件（仅白名单布尔字段，如 `hasPosts`、`hasPages`、`pagination.hasNext`；不支持表达式） |
| `{{> partials/header}}` | 局部模板展开，仅允许 `partials/` 下已校验的 `.html` 文件，禁止递归与越界路径 |

未知变量、未知集合、未知局部模板均抛 `SITE_TEMPLATE_UNKNOWN_VAR` / `SITE_TEMPLATE_INVALID_BLOCK`，不静默输出空串。禁止 `eval`、`new Function` 与执行型模板引擎（EJS/Pug 自由代码），避免 SSTI 与环境变量泄露。

变量白名单：

- 内容字段：`title`、`excerpt`、`slug`、`publicId`、`url`（站点路径）、`publishedAt`、`updatedAt`、`canonicalUrl`（`site.baseUrl + url`）、`seoDescription`（`excerpt` 或 `site.description`）、`ogImage`（内容首图或 `site.logo`）、`contentUrlBase`（`/p/<publicId>/` 或 `/posts/<slug>/`）；
- 站点字段：`site.title`、`site.description`、`site.domain`、`site.baseUrl`、`assetBase`（`/theme/<templateId>/`）、`menu`、`footer`、`logo`；
- 列表字段：`posts`、`pages`、`hasPosts`、`hasPages`；列表项字段 `this.title`、`this.excerpt`、`this.url`、`this.publishedAt`、`this.slug`、`this.publicId`；
- P1 分页字段（`archive` 分页模板）：`pagination.items`、`pagination.pageNumber`（从 1 起）、`pagination.hasNext`、`pagination.hasPrev`、`pagination.nextUrl`、`pagination.prevUrl`。

### 5.3 Markdown 转 HTML

`cbos.posts.content` 为 Markdown 原文（来源：`apps/src/pages/Content/PostEditorPage.tsx`）。渲染器使用与编辑器同栈的 `unified + remark-parse + remark-gfm + remark-rehype + rehype-stringify`（正式稳定版，声明到 `cloudfunctions/content/package.json`）：

- 默认 `allowDangerousHtml: false`：Markdown 内嵌原始 HTML 不直接透传；站点设置 `allowRawHtml=true` 时必须追加 `rehype-sanitize` 白名单清洗（P1，默认关闭）；
- 链接/图片 URL 协议白名单（`http:`、`https:`、站内相对路径），拒绝 `javascript:`、`data:`；站内链接按已生成路径清单校验，指向不存在路径时记录可观测警告（不阻断生成）；
- 转换结果注入 `{{{content}}}`；`{{content}}` 不使用（避免输出 Markdown 原文到 HTML 正文）。

模板示例（`post.html`）：

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>{{title}} - {{site.title}}</title>
  <meta name="description" content="{{seoDescription}}" />
  <link rel="canonical" href="{{canonicalUrl}}" />
  <meta property="og:image" content="{{ogImage}}" />
  <link rel="stylesheet" href="{{assetBase}}style.css" />
</head>
<body>
  {{> partials/header}}
  <article>
    <h1>{{title}}</h1>
    <time>{{publishedAt}}</time>
    <div class="content">{{{content}}}</div>
  </article>
  {{> partials/footer}}
</body>
</html>
```

文章列表模板片段（`archive.html`）：

```html
{{#if hasPosts}}
<ul>{{#each posts}}<li><a href="{{this.url}}">{{this.title}}</a> — {{this.publishedAt}}</li>{{/each}}</ul>
{{/if}}
```

### 5.4 生成流水线（全站生成）

`POST /content/sites/builds/preview`（生成并预览）与 `POST /content/sites/builds/publish`（发布）共用生成核心：

1. **前置校验与加锁**：站点 `active`、有 `active_template_id`、无进行中的生成/发布；读取站点设置与模板包；
2. **数据加载**（只读已发布公开且已关联的内容）：`cbos.posts` 中 `status='published'`、`visibility='public'`、`post_type IN ('post','page')`，且存在于 `static_site_contents`；列表按 `published_at DESC, id DESC`，首页取 `static_site_index_post_limit`、列表取 `static_site_archive_post_limit`（或 P1 分页大小）；
3. **生成页面清单**：
   - 首页 `/` → `index.html`；文章列表 `/archive` → `archive`（存在 `archive.html` 时）；404 `/404.html` → `404.html`；
   - 每篇文章：`postPath` 生成路径 → 对象键，先校验 slug 安全；
   - 每个已关联页面：`/p/<publicId>` → `p/<publicId>`；`mode='upload'` 的页面纳入清单但 `source='uploaded'`，**跳过模板渲染**；
   - 自动附加 `sitemap.xml`（来自页面清单，`lastmod` 取 `updated_at`/`published_at`）与 `robots.txt`（指向 sitemap + 站点 `robotsDisallow`）；
   - 路径冲突检测：`UNIQUE (site_id, path)`，冲突报 `SITE_BUILD_PATH_CONFLICT`；
4. **逐页渲染**：按页面类型选择模板文件，调用 `renderContentHtml` 生成 HTML（内容页先做 Markdown 转换）；记录每页 `path`、`object_key`、`size_bytes`、`checksum`、`source`、`content_id`；
5. **写入私有前缀快照**：全部生成页面写入 `builds/<buildId>/<相对对象键>`；对 `source='uploaded'` 的页面，从站点公开前缀下载其 HTML 与 `rendered_files` 资源写入同一快照目录，**确保快照包含线上完整页面集合**；生成记录 `status='previewed'`，`static_site_build_pages` 写清单；
6. **差异摘要**：与 `current_build_id` 的页面清单对比，生成 `diff_summary`（新增/修改/删除路径与数量），供预览弹窗展示；
7. **预览**（`builds/preview`，见 §5.5）：生成可访问预览链接，不写入站点公开前缀；
8. **发布**（`builds/publish`，可传 `buildId` 复用已预览版本，或省略则重新生成）：读取快照执行差异发布与失败补偿（见 §5.6）。

**生成上限（P0，可配置常量，需实测标定）**：模板包 ≤ 2MB、≤ 50 文件；单次生成页面数 ≤ 50、输出总量 ≤ 10MB（按云函数 60s 超时与逐页上传耗时保守取值，实测后调整；超过上限报 `SITE_BUILD_LIMIT_EXCEEDED`，P1 提供异步分片任务）。

### 5.5 预览隔离（修复 v3 缺陷）

v3 的「私有前缀单对象签名 URL」存在致命问题：HTML 内的绝对链接（`/theme/...`、`/posts/...`、`/p/...`）会解析到线上站点域名，导致预览混用线上样式与页面、跳转错误。修订为：

1. 生成后把预览集合（全部生成页面 + 模板资源副本 + 独立上传页面及其资源）写入 `previews/<buildId>/...`；
2. 对预览集合中每个对象调用 `createSignedUrl`（有效期 ≤900 秒），构建 `objectKey → signedUrl` 映射（含模板资源 `theme/<templateId>/...`）；
3. 对预览 HTML 做**精确链接替换**：仅处理 `<a href>`、`<link href>`、`<img src>`、`<script src>` 中指向站内路径的属性值，按映射表替换为对应签名 URL；不替换正文文本与外链；
4. 返回首页签名 URL 与页面清单（每项含路径与签名 URL）；签名过期后可基于同一预览快照重新签发，无需重新生成；
5. 确认发布或过期后清理 `previews/`；
6. **P1 升级**：独立预览域名 + CDN 回源到预览前缀 + `X-Robots-Tag: noindex` + 口令保护（Netlify Deploy Preview 模式），避免长 URL 签名与 900 秒有效期限制。

### 5.6 差异发布、失败补偿与原子切换（参考 Netlify）

**P0 差异发布**（无 CDN 写权限）：

1. 按 `diff_summary` 逐页上传新增与变更对象到站点公开前缀：`contentType: 'text/html; charset=utf-8'`，顺序为「普通页面 → 首页/列表 → 404 → sitemap/robots」；`source='uploaded'` 的对象已在站点公开前缀且已收入快照，无需重复写；
2. 删除当前线上 build 中不再存在、且不属于本次清单与保留路径的对象；清理循环处理 `listPaths` 的 `isTruncated`；
3. 成功：事务更新 `status='published'`、旧版本置 `superseded`、`static_sites.current_build_id`；清理 `previews/`；
4. **失败自动补偿**：任一上传/删除失败时，立即从上一 `published` build 的快照重放本次差异涉及的页面，并删除本次新增的多余对象，尝试恢复线上到发布前状态；记录 `failed` 与错误码；若补偿也失败，状态置 `needs_manual_recovery`，输出差异清单与可观测日志，提示管理员执行「回滚到上一版本」；禁止静默吞错或宣称发布成功。

**P1 原子切换**（账号级 CDN 权限就绪后）：

- 站点公开前缀按版本前缀组织 `releases/<buildId>/...`，每次生成写全新前缀并校验对象一致；
- 全部就绪后，仅修改 CDN「回源 URL 重写」单条规则的目标 Path（如 `/` → `/releases/<buildId>/$1`），实现一次指针切换；旧版本保留 1–2 个用于瞬时回滚；
- 切换前线上完全不受影响，消除 P0 的新旧混合窗口；切换规则下发延迟与缓存刷新纳入 P1 验收。

### 5.7 增量生成与内容下架联动

- **单条增量生成**：`POST /content/sites/contents/render`（`contentId`）在站点生成状态锁保护下执行：重渲染该内容 HTML → 写入站点公开前缀 → **同步写入当前 `current_build_id` 的私有前缀快照与 `static_site_build_pages`**（保持快照与线上一致，避免回滚丢失增量结果）→ 更新 `rendered_hash`、`rendered_files`；若影响首页/列表，返回 `requiresIndexRefresh=true`，由前端提示一键触发全站发布；
- **内容下架联动**：内容变为草稿/回收站或 `visibility=private` 时，P0 在内容保存成功后由内容云函数回调/调用站点内部下架接口（同租户、服务间鉴权），立即删除该内容站点对象并更新关联记录为 `unpublished`；若回调失败，记录可观测告警并在站点概览显示「待同步下架」计数与一键同步按钮；P1 改为待生成标记 + 异步任务合并处理；
- **slug 变更**：全站生成按新路径生成并清理旧对象；增量渲染对比 `rendered_files` 删除旧路径对象；
- **全站生成**：模板或站点变量变更后必须执行全站生成。

### 5.8 回滚

`POST /content/sites/builds/rollback`（入参 `buildId`）：取历史 `published`（或 `superseded`）生成的私有前缀快照，按 `static_site_build_pages` 清单逐页写回站点公开前缀并清理当前版本多余的旧对象；新建一条 `source='rollback'`、`source_build_id=<historyId>` 的生成记录并置 `published`，原记录置 `superseded`。快照包含模板生成的 HTML 与独立上传页面副本，且模板资源受保护不被清理，因此**回滚不依赖当前内容或模板状态**，可稳定还原历史页面。

### 5.9 页面独立上传（覆盖模板生成）

1. 前提：页面已在内容管理创建并发布，且在站点「内容关联」中关联；
2. `POST /content/sites/pages/create-upload`：校验关联、大小上限，签发私有前缀预签名直传地址（`pages-releases/<publicId>/<timestamp>.zip`）；
3. 客户端上传 zip（根含 `index.html` + 可选资源）；
4. `POST /content/sites/pages/publish`：下载 zip，按 §9 安全规则校验；默认拒绝 HTML 内相对 `src`/`href`（`SITE_PAGE_RELATIVE_ASSET`），可选 `injectBase=true` 注入 `<base href="/p/{publicId}/">`；先将资源写 `p/{publicId}/<path>`，最后将主 HTML 写到 `p/{publicId}`；更新关联记录 `mode='upload'`、`status='published'`、`path='/p/<publicId>'`、`rendered_files`、`source_package_key`；同时把上传对象同步进当前 build 快照；
5. 全站生成与回滚均保留 `mode='upload'` 页面，不会被模板覆盖；管理员可显式「恢复为模板生成」切回 `mode='template'` 并重新生成；
6. 取消关联/页面下架/删除时清理 `p/{publicId}` 及其资源对象。

### 5.10 渲染器与生成器测试点

- `{{var}}` 特殊字符转义、`{{{content}}}` 原样输出且仅允许正文变量；
- `{{#each}}`/`{{#if}}`/`{{> partial}}` 白名单解析、未知变量/块/局部模板报错、禁止递归；
- Markdown：标题/列表/代码块/GFM 表格、拒绝 `javascript:` 链接、默认不输出原始 HTML；
- 首页/列表/详情/404/sitemap/robots 页面清单与对象键生成、路径冲突、slug 非法拒绝；
- 模板激活预检（manifest/词法/试渲染）拒绝非法模板；
- 预览签名链接替换完整（页面、模板资源、独立上传资源均可达，无链接指向线上）；
- 差异发布失败补偿恢复上一版本；增量渲染写入快照；回滚同时还原模板页面与独立上传页面；
- 内容下架对象清理、生成上限与并发冲突（409）。

---

## 6. 接口契约与错误码

站点端点并入内容云函数 `content`（网关 `/content`，路径 `/sites/*`）；全部端点为 POST（JSON + Bearer 身份），读 `site:read`，写 `site:update`；内部下架回调使用服务间令牌；端点在 `packages/contracts/static-site.ts`（`SiteEndpoint`）声明，响应统一 V4 包络 `{ requestId, code, message, result }` 并经 `contentNormalizer` 归一。

| 端点 | 方法 | 说明 |
|---|---|---|
| `/content/sites/current` | POST | 唯一站点详情（缺失时以 slug=main 自动初始化），含当前模板、当前生成版本、域名状态、待同步下架计数 |
| `/content/sites/update` | POST | 修改站点名/描述、域名、站点变量与 `postPath` |
| `/content/sites/templates/list` | POST | 模板版本列表 |
| `/content/sites/templates/create` | POST | 创建模板上传会话（私有前缀预签名地址） |
| `/content/sites/templates/activate` | POST | 上传模板执行激活预检、发布模板资源到 `theme/<id>/` 并激活 |
| `/content/sites/templates/activate-builtin` | POST | 内置模板一键激活（入参 `name`）：后端直读函数产物 `public/templates/<name>/` 执行预检、登记记录、发布资源并激活 |
| `/content/sites/templates/delete` | POST | 删除未激活且无历史引用的模板并清理资源 |
| `/content/sites/contents/list` | POST | 关联内容列表（类型、模式、状态、路径、访问 URL、生成时间） |
| `/content/sites/contents/link` | POST | 关联文章/页面到站点（入参 `publicId` 或 `postId`） |
| `/content/sites/contents/unlink` | POST | 取消关联并清理线上对象 |
| `/content/sites/contents/render` | POST | 单条增量渲染内容页面（同步快照，返回是否需要刷新首页/列表） |
| `/content/sites/contents/sync-unpublished` | POST | 一键同步下架状态（P0 回调失败补偿入口） |
| `/content/sites/builds/list` | POST | 生成历史（状态、模板版本、页面数、时间、操作者） |
| `/content/sites/builds/pages` | POST | 某次生成的页面清单 |
| `/content/sites/builds/preview` | POST | 全站生成到私有前缀预览快照，返回差异摘要与短期签名预览 URL |
| `/content/sites/builds/publish` | POST | 发布指定预览版本或立即全站生成并发布（含失败补偿） |
| `/content/sites/builds/rollback` | POST | 从历史生成快照回滚 |
| `/content/sites/pages/create-upload` | POST | 页面独立上传会话（私有前缀预签名地址） |
| `/content/sites/pages/publish` | POST | 校验独立页面包并写入 `p/{publicId}` |
| `/content/sites/internal/unpublish` | POST | 内容服务间下架回调（`x-site-internal-token`，无会话） |
| P1：`/content/sites/domain/*`、`/content/sites/cache/purge`、`/content/sites/pages/rollback`、异步生成队列 |  | 自助域名绑定/验证、CDN 刷新、页面上传版本回滚、大站点分批生成 |

生成状态机：`generating → previewed → publishing → published`；发布失败进入 `failed` 或 `needs_manual_recovery`；新发布成功后旧版本置 `superseded`。同站点同时只允许一个进行中的生成/发布；增量渲染受同一状态锁保护。

**错误码字典**（HTTP 状态与处置）：

| 错误码 | HTTP | 含义与处置 |
|---|---|---|
| `SITE_TEMPLATE_UNKNOWN_VAR` / `SITE_TEMPLATE_INVALID_BLOCK` | 400 | 模板变量/区块不在白名单；修改模板包后重新预检，可重试 |
| `SITE_TEMPLATE_PRECHECK_FAILED` | 400 | 模板激活预检失败（manifest/词法/试渲染）；返回预检报告 |
| `SITE_CONTENT_SLUG_INVALID` | 400 | 文章 slug 不符合 URL 安全格式；修改内容 slug 后重新关联/生成 |
| `SITE_BUILD_PATH_CONFLICT` | 409 | 生成页面路径重复或占用保留路径；调整内容 slug 或站点 `postPath` |
| `SITE_BUILD_LIMIT_EXCEEDED` | 400 | 超过模板包/页面数/输出体积上限；缩减内容或走 P1 异步任务 |
| `SITE_BUILD_IN_PROGRESS` | 409 | 同站点已有进行中的生成/发布；等待完成后重试 |
| `SITE_PAGE_RELATIVE_ASSET` | 400 | 独立页面含相对资源路径；改用绝对路径或勾选 `injectBase` |
| `SITE_PACKAGE_*` | 400 | 模板包/页面包非法（路径穿越、扩展名、大小、zip 炸弹、缺入口等）；修正包后重试 |
| `SITE_STORAGE_FAILED` | 502 | 云存储读写/列举异常；保留底层错误码并记录可观测日志，**不得伪装成限流** |
| `SITE_PUBLISH_COMPENSATION_FAILED` | 500 | 发布失败且补偿未成功；状态 `needs_manual_recovery`，需人工执行回滚 |

---

## 7. 前端设计（并入内容管理默认模块）

```text
apps/src/pages/Sites/
├─ SitePage.tsx                       # BUILTIN_ROUTES 登记 /site，权限 site:read
├─ hook/{useSiteDetail,useSiteTemplates,useSiteContents,useSiteBuilds}.ts
└─ layout/{SiteOverview,TemplatePanel,ContentLinkPanel,BuildPanel,PageUploadDialog,PreviewDialog}.tsx
apps/src/services/static-site.service.ts # 统一经 @apps/utils 的 requestWithTenant 调用 /content/sites
apps/src/register/router.ts              # BUILTIN_ROUTES 静态登记站点路由
```

页签设计（默认页签为缓存记录）：

- **缓存记录**：「生成并预览」→ 预览弹窗（差异摘要：新增/修改/删除、打开签名预览首页与页面清单、签名过期可重新签发）→「确认发布」；生成历史、页面清单、回滚按钮；失败时展示补偿状态与恢复指引；
- **站点配置**：站点名、独立域名与状态、访问地址（复制/打开）、当前模板与生成版本、CDN 延迟提示、「待同步下架」计数与一键同步；站点变量表单（title/description/logo/menu/footer/ogImage）、`postPath` 与 `robotsDisallow`、提示「模板变更需重新生成站点」；
- **模板设置**：下载内置示例模板、上传模板包与激活（展示预检报告）、模板版本列表；
- **内容关联**：文章/页面列表（来自内容管理），操作「关联/取消关联」；展示标题/`publicId`/类型/模式/状态/访问路径；操作「单条生成」「独立上传」（页面）、「恢复为模板生成」、打开 `/p/{publicId}`；非法 slug 与下架状态明确提示；
- 数据层 `apps/src/services/static-site.service.ts`，缓存键 `['static-sites', ...params, 'list' | 'detail']`，写操作按资源失效；
- 站点能力属于内容管理内置功能页，不受 `cloudbaseone.config.ts` 的 `enabledModules` 控制；侧栏使用独立菜单 `/sites`，归属「内容管理」分组。

---

## 8. 独立域名与环境准备

### 8.1 首页/404 配置矩阵（按平台实测选择）

| 条件 | 首页 `/` 实现 | 404 实现 | 说明 |
|---|---|---|---|
| 专用桶支持开启 COS 静态网站配置 | 桶配置索引文档 `index.html`；CDN 源站选**静态网站域名** | 桶/静态网站配置错误文档 `404.html` | CDN 源站若选默认域名，静态网站配置会失效（腾讯云 CDN 文档明确） |
| 桶不能开启静态网站配置 | CDN「回源 URL 重写」：全路径匹配 `/` → 目标 Path `/index.html` | CDN 错误页配置指向 `/404.html`（或 SPA 回退 `index.html`） | 单域名最多 100 条规则；写规则需账号级权限，准备阶段手工完成，P1 自助化 |
| 统一使用 CloudBase 默认云存储桶 `cms` | CDN「回源 URL 重写」：`/` → `public/index.html`，其余路径 → `public/$1` | CDN 错误页指向 `public/404.html` | 单域名最多 100 条规则；准备阶段手工配置，P1 自助化 |

### 8.2 准备步骤

| 步骤 | 内容 | 完成判据 |
|---|---|---|
| 1 | 确认 CloudBase 云存储默认桶 `cms` 可用，无需创建站点公开前缀或配置桶名；站点对象统一落在 `public/` 与 `private/` | 云函数以 `CLOUDBASE_APIKEY` 读写成功 |
| 2 | 确认云存储公开域名（`cdn_domain`）可访问 `public/` 下对象并记录；实测 `/`、`/archive`、`/posts/<slug>`、`/p/<publicId>` 四类路径与无扩展名对象访问行为 | 四类路径按 §4 返回预期对象 |
| 3 | 按 §8.1 矩阵配置首页/404 与独立域名 CDN 接入（备案域名 + 证书），并配置安全响应头与缓存规则（HTML 不缓存或短缓存，静态资源长缓存） | `https://<domain>/` 可访问首页；`/p/<publicId>`、`/posts/<slug>` 返回 200；安全头完整 |
| 4 | 站点记录 `domain`、`domain_status`、`cdn_domain`；未生效前 UI 使用 `cdn_domain` 展示访问地址 | 站点详情显示正确访问地址 |

**CSP 与模板脚本约束**（模板包视为 `site:update` 管理员可信代码，但仍需与响应头一致）：

- 模板激活预检禁止内联 `<script>` 与 `on*=` 事件属性；站点脚本统一放 `theme/<templateId>/*.js`；
- 独立域名响应头建议：`Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' <VITE_FILE_DOMAIN> data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`；另配 HSTS、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`；
- P0 私有前缀签名预览 URL 不可自定义响应头，预览仅限管理员且签名 ≤900 秒；P1 独立预览域名启用 `X-Robots-Tag: noindex` 与同等级安全头。

> 域名前置依赖：已 ICP 备案域名、有效 SSL 证书、DNS 解析权限。后台自助绑定与 CDN 刷新为 P1。

---

## 9. 安全与运维

| 控制点 | 要求 |
|---|---|
| 鉴权与权限 | 全部端点 Bearer 身份 + 权限码守卫；读 `site:read`、写 `site:update`；租户守卫不可跳过；内容下架回调使用服务间鉴权与租户校验 |
| 前缀隔离 | 站点公开前缀只放公开页面与模板资源；生成/预览快照、模板包、页面上传包只进私有前缀；删除逻辑只作用于站点公开/私有前缀，不触碰媒体库 `default/` |
| 模板渲染安全 | 白名单占位符与受限区块，不执行任意代码；`{{{content}}}` 唯一原样变量；未知变量报错；Markdown 默认不输出原始 HTML、URL 协议白名单；渲染器不访问环境变量/密钥 |
| 上传校验 | 模板包与页面包统一校验：路径白名单与穿越、大小写冲突、扩展名白名单、文件数/大小、zip 炸弹、必需入口文件、禁止符号链接/内联脚本/事件属性/服务端脚本（`.php/.jsp/.asp/.exe/.sh/.bat` 等） |
| 页面安全 | `publicId` 为不可变 UUID；草稿/私有内容禁止生成站点对象；`injectBase` 需管理员显式勾选 |
| 凭据 | `CLOUDBASE_APIKEY` 日常读写；`CLOUDBASE_SECRET_ID/KEY` 仅在管理面使用，最小权限专用子账号，不入库/不下发前端/不写日志；`.env` 不入库 |
| 幂等与并发 | 生成 CAS + 部分唯一索引；增量渲染 `rendered_hash` 跳过未变化内容并同步快照；`UNIQUE (site_id, path)` 防路径冲突 |
| 发布一致性 | P0「先新后旧 + 失败自动补偿回滚」；补偿失败置 `needs_manual_recovery` 并输出差异清单；P1 原子指针切换；禁止宣称 P0 为原子发布 |
| 容量与清理 | 云函数 60s 超时下逐页上传，P0 上限按 50 页/10MB 保守设置并实测标定；`listPaths` 清理必须处理 `isTruncated` 循环分页；模板资源按历史 build 引用保护；预览与过期快照按保留策略清理，清理失败写可观测日志并允许重试 |
| 限流 | 全站生成、模板激活、页面上传沿用 `createRateGuard` 限流 |
| 删除与下架 | 站点删除需输入 slug 二次确认并拒绝进行中生成；页面下架/取消关联/内容转草稿时清理对应对象；清理失败记录状态可重试，不静默吞错 |
| 审计 | 站点 CRUD、模板上传/预检/激活/删除、内容关联/取消/增量渲染/同步下架、全站生成/预览/发布/补偿/回滚、页面独立上传均写现有日志 sink（操作者、站点、目标 ID、结果、耗时）；禁止记录 HTML 正文、模板内容与签名 URL |
| CDN 缓存 | 发布/渲染/页面更新后提示 CDN 延迟；HTML 短缓存、模板资源长缓存；P1 接 CDN 刷新，失败重试可观测 |

---

## 10. 实施计划与验证

### 10.1 分期

| 阶段 | 内容 | 产出 |
|---|---|---|
| 准备 | 完成 §8 全部步骤（独立域名、证书、响应头、首页/404 回源重写矩阵、四类路径实测） | 平台就绪记录与访问验收 |
| P0 | `packages/contracts/static-site.ts`、五张表与迁移、权限 seed、`cloudfunctions/content/lib/sites` 与 `routes/sites`（站点 CRUD、模板预检/激活、内容关联、模板渲染器、全站生成/签名预览/差异发布/失败补偿/回滚、增量渲染与快照同步、内容下架联动、页面独立上传）、`apps/src/pages/Content/Sites` 列表面板与四页签详情、单测/契约测试 | 后台完成「下载示例模板 → 上传/激活 → 关联文章/页面 → 生成并预览 → 发布 → 独立域名访问首页/列表/文章/页面 → 独立上传页面 `/p/{publicId}` → 下架联动 → 回滚 → 删除站点」闭环 |
| P1 | 原子切换（CDN 回源指针）、独立预览域名与 noindex、异步生成队列与分页/分类/标签/RSS、页面上传版本历史与一键回滚、CI 部署令牌（哈希存储可吊销）、后台自助域名绑定/验证、CDN 刷新、正文原始 HTML 白名单配置 | 规模化、原子性与自动化 |

### 10.2 验证要求（P0 完成标准）

- 单元/集成测试（逐项列出通过/失败）：模板变量转义、未知变量/块报错、`{{#each}}`/`{{#if}}`/`{{> partial}}` 白名单、模板激活预检、Markdown 转 HTML 与协议白名单、默认不输出原始 HTML；首页/列表/详情/404/sitemap/robots 页面清单与对象键、路径冲突、slug 非法拒绝；签名预览链接替换完整（无链接指向线上）；差异发布失败补偿与 `needs_manual_recovery`；增量渲染写入快照；回滚同时还原模板页面与独立上传页面；内容下架清理对象；生成上限与并发冲突 409；权限不足 403；失败摘要不含凭据；
- 命令门禁：`pnpm run lint`、`pnpm run typecheck`、`pnpm run test`、`pnpm run build`、`pnpm run cloudbase:build`；
- 手工验收（由用户在浏览器完成，不截图）：配置站点与示例模板 → 关联文章/页面 → 生成并预览（核对预览样式与页面跳转均自洽）→ 发布 → 访问 `https://<独立域名>/`、`/archive`、`/posts/<slug>`、`/p/<publicId>`、`/sitemap.xml` → 修改模板重新生成 → 独立上传页面并访问 `/p/{publicId}` → 全站生成确认上传页面未被覆盖 → 内容下架并确认对象立即清理 → 回滚 → 删除站点后资源清理；
- 安全配置验收：独立域名响应头包含 CSP/HSTS/X-Content-Type-Options/X-Frame-Options/Referrer-Policy；私有前缀仅通过签名 URL 访问且签名预览链接过期失效；站点删除不影响媒体库对象。

### 10.3 容量配置（P0 生效常量）

P0 上限集中声明于 `cloudfunctions/content/lib/sites/config.ts` 的 `SITE_LIMITS`；下表键名为后续接入 `/options` 动态配置的预留目录，当前不读取系统配置（`cbos.system_config`），待实测标定后按需接入。

| 配置键 | 默认值 | 说明 |
|---|---|---|
| `static_site_build_retention` | `10` | 私有前缀生成快照保留份数 |
| `static_site_template_retention` | `5` | 模板包保留份数 |
| `static_site_index_post_limit` | `20` | 首页模板可获取的最新文章数 |
| `static_site_archive_post_limit` | `100` | 文章列表模板可获取的文章数（P1 分页改为分页大小，默认 10） |
| `static_site_max_build_pages` | `50` | 单次生成页面数上限（按 60s 超时保守取值，实测标定） |
| `static_site_max_build_bytes` | `10485760` | 单次生成输出总量上限（初始建议，按实测标定） |
| `static_site_template_max_bytes` | `2097152` | 模板包大小上限 |
| `static_site_page_package_max_bytes` | `5242880` | 页面独立上传包上限 |

---

## 附录 A：完整审计发现与处置

| # | 审计发现 | 风险 | 处置（落实章节） |
|---|---|---|---|
| 1 | v3 预览使用私有前缀单对象签名 URL，HTML 内绝对链接 `/theme/...`、`/posts/...` 会指向线上站点公开前缀 | 预览样式/跳转错乱，无法验收 | 改为私有前缀预览集合 + 签名 URL 全链接精确替换；P1 独立预览域名（§5.5） |
| 2 | v3 生成快照未包含 `mode='upload'` 页面，回滚按清单写回会丢失独立上传页面 | 回滚后页面缺失或残留 | 快照收录独立上传页面与资源副本；回滚不依赖当前模板/内容（§5.4、§5.8、§5.9） |
| 3 | v3 增量渲染直接写站点公开前缀但不更新当前 build 快照 | 回滚丢失增量结果、与全站发布冲突 | 增量渲染持同一状态锁并同步写入当前快照与页面清单（§3.1、§5.7） |
| 4 | v3 发布失败仅提示「可能新旧混合」，无恢复动作 | 线上长期半更新 | P0 失败自动补偿回滚，补偿失败置 `needs_manual_recovery` 并输出差异清单；P1 CDN 回源指针原子切换（§5.6、§6） |
| 5 | 内容转草稿/私有不会主动通知站点模块 | 已下架内容仍公开可访问 | P0 内容保存成功后服务间回调下架 + 失败告警与一键同步；P1 事件化（§5.7、§7） |
| 6 | 首页 `/` 与 404 的平台实现表述笼统；CDN 配置 COS 源时静态网站配置需选静态网站域名 | 首页 404 或静态网站配置失效 | 补齐配置矩阵与准备阶段四类路径实测（§2.1、§8.1、§8.2） |
| 7 | 模板资源清理可能破坏历史快照回滚 | 回滚后页面破图/失样式 | 历史 build 引用的模板资源禁止清理，删除模板时校验引用（§5.1、§9） |
| 8 | 模板错误仅在生成时暴露 | 上线前才发现模板非法 | 激活三步预检：manifest、词法、样例试渲染，输出预检报告（§5.1、§7） |
| 9 | 缺少成熟 SSG 常见能力：分页、sitemap/robots、SEO 元信息、数据作用域 | 站点能力不足，SEO 不可控 | P0 自动产出 sitemap/robots 与 canonical/OG/seoDescription 变量、明确数据级联优先级；P1 分页/分类/标签/RSS（§2.2、§4.2、§5.2、§5.4） |
| 10 | CSP 要求与模板可含脚本存在冲突 | 安全头配置与模板不符 | 预检禁止内联脚本/事件属性，脚本外部化；给出具体 CSP 建议与图片域名放行（§5.1、§8.2） |
| 11 | 历史内容 `slug` 可能含中文/空格/斜杠（新保存仅允许 1-80 位纯数字，冲突返回 409 `SLUG_CONFLICT`），与对象键白名单冲突 | 生成大面积失败 | 关联/生成时按 URL 安全正则校验，非法报 `SITE_CONTENT_SLUG_INVALID` 并提示修改内容 slug（§4.1、§6） |
| 12 | 错误码分散在各章节，无集中契约 | 前后端对接与排障成本高 | 新增错误码字典与 HTTP 状态/处置表（§6） |
| 13 | P0 上限 200 页/20MB 与 60s 云函数超时可能不匹配；清理未考虑列举上限 | 生成超时、清理漏对象 | P0 保守上限 50 页/10MB 并实测标定；`listPaths` 处理 `isTruncated`；P1 异步分片（§5.4、§9、§10.3） |
| 14 | 缺少首套可直接验收的模板包 | 首次落地无模板可用 | P0 附带内置示例模板并提供下载入口（§5.1、§7、§10.1） |
