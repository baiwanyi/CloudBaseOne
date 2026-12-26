# CMS 核心框架建设方案

> 所属方案：[微边商户运营平台（Webian Merchant CloudBase）](../../README.md)。本文基于仓库现有代码、设计文档与 GitHub 开源 CMS 对照结论，规划先构建可扩展 CMS 核心框架，再基于该框架进行内容运营、官网展示、租户单页、媒体与插件主题等能力扩展。

**版本**：0.5  
**日期**：2026-12-09  
**状态**：方案稿／待评审  
**适用范围**：Web 管理后台、官网 SSG、租户单页、CloudBase 云函数、CloudBase PostgreSQL、数据库迁移、跨端测试与部署脚本

---

## 目录

1. 结论摘要
2. 现状架构、依赖与缺口
3. GitHub 开源 CMS 对照与取舍
4. 目录详细规划
5. 目标架构与核心模块划分
6. 内容模型与数据存储设计
7. 插件与主题扩展机制
8. 路由与管理后台结构
9. 权限体系与安全设计说明
10. 迁移与兼容策略
11. 分阶段实施路线图与里程碑
12. 风险与验收标准
13. 开放问题与决策项
14. 版本记录

---

## 1. 结论摘要

当前仓库处于**文档先行、前端骨架化、后端未落地**阶段：已有完整的产品与架构设计文档、React 管理端骨架、共享类型、统一 API 包络和官网静态内容接缝，但云函数、数据库、CMS 管理端、媒体库、插件/主题机制、权限服务端守卫、测试均未实现。

现有 `packages/shared-types`、`apps/src/router/admin.tsx`、`apps/src/shared/utils/api.ts`、`website/src/server/content-source.ts` 和 `scripts/prerender-website.mjs` 已经为 CMS 提供了可复用边界。建议不移植 WordPress 代码，而是参考 WordPress 的“内容模型 + 插件 + 主题 + 钩子 + 后台 + 角色”结构，结合现有 CloudBase 技术栈，自研一个**契约驱动、多租户、受控扩展、静态发布友好**的 CMS 核心框架。

总体建设路径：

1. 冻结 CMS 契约、数据模型、权限模型、扩展模型和目录边界。
2. 以现有规划中的 `content` 云函数作为 CMS 核心宿主，补齐内容类型、文档、修订、发布、媒体、菜单、站点配置。
3. 管理后台先打通“内容创建 → 审核 → 发布 → 官网读取 → 静态重建”的最小闭环。
4. 再引入插件、主题、钩子和扩展治理能力。
5. 最后把现有静态官网内容、帮助文章、套餐、租户页、广告位等迁移进 CMS。

---

## 2. 现状架构、依赖与缺口

### 2.1 当前架构盘点

| 维度 | 现状 | 判断 |
|---|---|---|
| 工程形态 | pnpm workspace，根包 + 同级 `../cloudbaseone` | 统一使用 pnpm；`cloudbaseone` 提供 `cbf` CLI、SDK 与框架函数 |
| 运行时与构建 | Node `>=26`、React 19.3.1、React Router 8.5.3、Vite 8、Tailwind 4、TypeScript 6 | 管理端 `apps/`、官网 `website/`、外向屏 `display/` 三个 Vite root |
| 共享资产 | `packages/shared-types/`、`packages/shadcn/` | 共享类型是全仓契约中心；shadcn 组件可支撑 CMS 后台 |
| 管理端 | 仅工作台占位 + 分类 CRUD 完整打通 | `ADMIN_ROUTES` 单表驱动路由、菜单、面包屑、权限，适合扩展 CMS 菜单 |
| 官网 | 五页、租户单页、文章页，数据来自 `website/src/content/*.ts` | `content-source.ts` 是天然 CMS 数据源接缝 |
| API | 前端统一 `invoke()` 调云函数，强制 `ApiResult` 包络与 `requestId` | 协议层可复用；当前仅 `auth.currentUser` 与分类端点真正接入 |
| 后端 | 无 `cloudfunctions/` 目录；文档规划 16 个业务函数 | CMS 后端、PG、RLS、审计、媒体、发布均未实现 |
| 认证权限 | 前端有 6 角色、权限码、路由守卫；服务端无守卫 | 当前仅为体验控制，授权必须下沉到云函数与 RLS |
| 测试质量 | `vitest.config.mts` 已配置，`__tests__/` 只有 `.gitkeep` | 无用例、无 CI、无服务端日志设施 |
| 文档 | 已有大量产品、架构、模块与开源调研文档 | 规划充分，但存在代码与文档口径差异 |

### 2.2 关键可复用资产

| 资产 | 文件/目录 | 复用方式 |
|---|---|---|
| 契约与 DTO | `packages/shared-types/` | 扩展 CMS 内容契约、扩展 Manifest、Hook 名、权限码 |
| API 包络 | `apps/src/shared/utils/api.ts` | 复用 `invoke()`、包络解析、错误归一 |
| 请求链路 | `apps/src/shared/utils/request.ts` | 复用 `requestId`、错误码归一与 `RequestError` |
| 后台路由 | `apps/src/router/admin.tsx` | 扩展 CMS 菜单与路由元数据 |
| 内容源接缝 | `website/src/server/content-source.ts` | 从静态源适配为 CMS 公开内容源 |
| 预渲染 | `scripts/prerender-website.mjs` | 从固定路径升级为 CMS 动态路径 |
| UI 组件 | `packages/shadcn/ui/` | 复用表格、表单、弹窗、侧栏、图表等后台组件 |

### 2.3 主要缺口

| 缺口 | 说明 |
|---|---|
| CMS 内容后端 | 无内容类型、文档、修订、发布、媒体、菜单、站点设置 API |
| 持久化内容模型 | 现有 `SiteSection`、`ArticleDto` 是渲染 DTO，不是可迁移的持久化 schema |
| 管理端 | 无文章、页面、媒体、菜单、主题、插件、内容类型管理界面 |
| 多租户内容作用域 | `tenantCode` 目前靠静态数组手工过滤，缺服务端租户上下文与 RLS |
| 发布流水线 | 无草稿、审核、定时发布、回滚、静态增量重建、CDN 刷新 |
| 扩展机制 | 无插件清单、生命周期、钩子总线、主题模板层级、扩展权限 |
| 权限落地 | 角色和权限码仅前端使用，服务端与数据库无强制校验 |
| 质量保障 | 无契约测试、权限负向测试、迁移测试、CI 门禁 |
| 文档口径 | README 中 React Router v7 与实际 8.5.3 不一致；Web SDK 实际走 `cloudbaseone/sdk` |

---

## 3. GitHub 开源 CMS 对照与取舍

项目已有《开源参考与对比分析》结论：**不存在可整体替代当前业务的开源项目；采用“结构参考 + 自研实现”，不引入开源后端代码，许可证是硬约束。** 本节补充 CMS 框架维度对照。

| 项目 | GitHub 数据 | 核心机制 | 可借鉴点 | 不采纳点 |
|---|---:|---|---|---|
| [WordPress/WordPress](https://github.com/WordPress/WordPress) | 21.6k stars；GitHub 标注 Other | `wp-content/plugins`、`wp-content/themes`、`wp-includes/plugin.php` 的 Action/Filter Hook、`wp-admin` | 插件/主题目录、Action/Filter、模板层级、角色能力模型 | PHP 单体、数据库模型、运行时加载任意插件代码 |
| [strapi/strapi](https://github.com/strapi/strapi) | 73.7k stars；Other | `content-type-builder`、`content-manager`、`permissions`、`upload`、`content-releases`、`review-workflows` | 内容类型构建器、RBAC、审核流、上传、数据迁移 | 许可证需法务核验；Node 运行时与 CloudBase 结构不同 |
| [directus/directus](https://github.com/directus/directus) | 39.1k stars；Other | 数据库优先、`extensions-sdk`、`extensions-registry`、`themes`、多存储驱动 | 扩展 SDK、主题包、数据库映射、字段类型系统 | Vue 后台与 Directus 运行时不直接复用；许可证需核验 |
| [payloadcms/payload](https://github.com/payloadcms/payload) | 46.2k stars；MIT | `collections`、`fields`、`auth`、`versions`、`uploads`、`admin`，多租户/电商/表单等官方插件 | 配置即 schema、字段类型、版本管理、访问控制、插件化 | Next.js/Express 运行时与本项目不同 |
| [keystonejs/keystone](https://github.com/keystonejs/keystone) | 10.0k stars；MIT | GraphQL + React，schema 驱动 Admin UI，字段与访问控制 | schema 驱动后台、字段抽象、访问控制模型 | GraphQL 优先与现有云函数端点协议不一致 |
| [TryGhost/Ghost](https://github.com/TryGhost/Ghost) | 56.0k stars；MIT | 发布、成员、订阅、主题、编辑工作流 | 发布状态机、编辑体验、主题体系 | 偏博客/会员订阅，不适配多门店 SaaS |
| [drupal/drupal](https://github.com/drupal/drupal) | 4.3k stars；GPL 系列 | Module、Hook、Block、Role/Permission、内容类型 | 钩子命名、区块、角色权限细分 | PHP 架构重、升级复杂 |
| [wagtail/wagtail](https://github.com/wagtail/wagtail) | 20.8k stars；BSD 风格 | Django 内容型 CMS、StreamField、页面树、审核工作流 | 区块字段、页面树、编辑审核体验 | Python/Django 技术栈不适配 |

### 3.1 取舍结论

1. **结构参考 WordPress**：插件/主题分离、钩子、模板层级、后台菜单、角色能力。
2. **工程参考 Payload + Strapi**：内容类型 schema 化、字段注册表、版本管理、RBAC、审核流。
3. **扩展参考 Directus**：扩展 SDK、扩展注册表、主题包、存储驱动抽象。
4. **发布参考 Ghost**：草稿、审核、定时发布、静态站点消费。
5. **不直接引入任何 CMS 后端代码**：技术栈不一致，且部分许可证不适合商业 SaaS 直接复制。

---

## 4. 目录详细规划

### 4.1 规划原则

1. **不预建空目录**：以下目标目录按阶段创建，只有进入对应阶段才落地。
2. **现有目录优先扩展**：优先扩展 `apps/`、`packages/shared-types/`、`website/`、`scripts/`、`__tests__/`；新增顶层目录仅限 `cloudfunctions/`、`database/`、`deploy/`。
3. **契约目录先于功能目录**：先有 `packages/shared-types/cms/`，再有后台、云函数、数据库和测试目录。
4. **前后端依赖单向**：`packages/shared-types` 不依赖任何端；`apps/`、`website/`、`cloudfunctions/` 只能依赖共享契约，不互相引用源码。
5. **云函数按业务域聚合**：CMS 核心先放在规划的 `content` 云函数内，不在初期新建独立 `cms` 云函数。
6. **测试目录与模块目录同构**：CMS 的单元、契约、集成、安全、性能、E2E 用例均按 `cms/` 子目录组织。
7. **数据库变更全部可追踪**：所有 DDL、RLS、种子数据、迁移校验脚本落到 `database/`，禁止临时 SQL 散落。

### 4.2 目标根目录总览

```text
webian-merchant-cloudbase/
├─ apps/                                  # Web 管理后台，CSR
├─ website/                               # 官网 + 租户单页 + 文章页，SSG
├─ display/                               # 外向屏，CSR
├─ packages/                              # 共享契约与 UI 包
├─ cloudfunctions/                        # 业务自有云函数
├─ cloudrun/                              # 常驻服务，如 display-ws
├─ database/                              # PG 迁移、RLS、种子数据、校验脚本
├─ scripts/                               # 构建、迁移、校验、预渲染脚本
├─ deploy/                                # 部署配置与 CD 辅助脚本
├─ __tests__/                             # 跨端测试
├─ docs/                                  # 产品、架构、模块与工程文档
├─ .codebuddy/memory/                     # 工作日志
├─ .env                                   # 本地环境变量，不入库
├─ .gitignore
├─ components.json
├─ eslint.config.mjs
├─ package.json
├─ pnpm-lock.yaml
├─ pnpm-workspace.yaml
├─ tsconfig.base.json
├─ tsconfig.json
├─ vite.config.ts
├─ vitest.config.mts
└─ README.md
```

> 目录边界：框架源码仓库不存放业务预设内容。可复用预设内容放在独立内容套件仓库/包中，二次开发项目的私有内容放在项目自己的 `cms-content/` 目录，详见 4.12。

### 4.3 `packages/` 目录规划

```text
packages/
├─ shared-types/                          # 已存在：全仓共享类型唯一来源
│  ├─ api.ts                              # 已存在：ApiResult、错误码等
│  ├─ auth.ts                             # 已存在：角色、权限码、SessionContext
│  ├─ category.ts                         # 已存在：分类 DTO
│  ├─ pagination.ts                       # 已存在：分页 DTO
│  ├─ site.ts                             # 已存在：官网渲染 DTO；保留，不承载持久化 schema
│  ├─ cms/                                # 待建：CMS 核心契约
│  │  ├─ content.ts                       # 内容类型、文档、状态、可见性 DTO
│  │  ├─ revision.ts                      # 版本快照、发布记录、回滚 DTO
│  │  ├─ media.ts                         # 媒体资产、上传凭证 DTO
│  │  ├─ menu.ts                          # 菜单与菜单项 DTO
│  │  ├─ taxonomy.ts                      # 分类法、术语 DTO
│  │  ├─ block.ts                         # 区块类型与区块实例 DTO
│  │  ├─ extension.ts                     # 插件/主题 Manifest、生命周期 DTO
│  │  ├─ hook.ts                          # Hook 名、订阅、执行结果 DTO
│  │  ├─ permission.ts                    # CMS 权限码与能力范围
│  │  ├─ schema.ts                        # 字段类型、schema 版本、校验契约
│  │  └─ index.ts                         # CMS 契约统一出口
│  └─ index.ts                            # 已存在：补充导出 cms
├─ shadcn/                                # 已存在：shadcn CLI 生成产物
│  ├─ ui/
│  ├─ hooks/
│  └─ lib/
├─ cms-contracts/                         # 视规模再建：生成的端点契约
│  ├─ endpoints.d.ts                      # 由 cbf types 生成，禁止手工改
│  └─ endpoints.json                      # 由 cbf types 生成，禁止手工改
└─ cms-sdk/                               # 视规模再建：前端 CMS SDK
   ├─ client.ts                           # 统一调用 admin.cms.* / public.cms.*
   ├─ content.ts                          # 内容文档查询与变更封装
   ├─ media.ts                            # 上传凭证与媒体引用封装
   └─ index.ts
```

职责边界：

| 目录 | 职责 | 禁止事项 |
|---|---|---|
| `packages/shared-types/cms/` | 手写稳定业务契约、DTO、权限码、Manifest 类型 | 不引入运行时 SDK，不导入端应用代码 |
| `packages/cms-contracts/` | 存放由 `cbf types` 生成的端点类型 | 禁止手工编辑生成文件 |
| `packages/cms-sdk/` | 收敛前端对 CMS 端点的调用 | 不直接拼端点字符串，不保存密钥 |

### 4.4 `cloudfunctions/` 目录规划

```text
cloudfunctions/
├─ auth/                                  # 待建：身份与权限边界
├─ product/                               # 待建：商品、分类
├─ content/                               # 待建：CMS 核心宿主，对应规划中的 content 函数
│  ├─ index.ts                            # main 入口与请求分发
│  ├─ function.config.ts                  # 函数部署配置唯一来源
│  ├─ package.json
│  ├─ tsconfig.json
│  ├─ README.md
│  ├─ routes/                             # 端点路由层，只做入参、守卫、出参
│  │  ├─ auth-current-user.ts             # 预留/兼容，视实际归属调整
│  │  ├─ admin-cms-content-type.ts
│  │  ├─ admin-cms-document.ts
│  │  ├─ admin-cms-revision.ts
│  │  ├─ admin-cms-media.ts
│  │  ├─ admin-cms-menu.ts
│  │  ├─ admin-cms-taxonomy.ts
│  │  ├─ admin-cms-theme.ts
│  │  ├─ admin-cms-plugin.ts
│  │  ├─ admin-cms-setting.ts
│  │  ├─ public-cms.ts
│  │  ├─ internal-cms-publish.ts
│  │  └─ internal-cms-reindex.ts
│  ├─ lib/
│  │  ├─ cms/
│  │  │  ├─ schema/
│  │  │  │  ├─ field-types.ts             # 字段类型注册表
│  │  │  │  ├─ content-type.ts            # 内容类型编译与校验
│  │  │  │  ├─ block-registry.ts          # 区块注册表
│  │  │  │  └─ migrations.ts              # schema 版本迁移
│  │  │  ├─ repository/
│  │  │  │  ├─ document-repository.ts
│  │  │  │  ├─ content-type-repository.ts
│  │  │  │  ├─ media-repository.ts
│  │  │  │  ├─ menu-repository.ts
│  │  │  │  └─ taxonomy-repository.ts
│  │  │  ├─ revision/
│  │  │  │  ├─ create-revision.ts
│  │  │  │  ├─ diff-revision.ts
│  │  │  │  └─ rollback.ts
│  │  │  ├─ publication/
│  │  │  │  ├─ publish.ts
│  │  │  │  ├─ unpublish.ts
│  │  │  │  ├─ schedule.ts
│  │  │  │  └─ status-machine.ts
│  │  │  ├─ media/
│  │  │  │  ├─ upload-token.ts
│  │  │  │  ├─ reference-check.ts
│  │  │  │  └─ delete-guard.ts
│  │  │  ├─ menu/
│  │  │  │  └─ menu-tree.ts
│  │  │  ├─ taxonomy/
│  │  │  │  └─ term-tree.ts
│  │  │  ├─ hooks/
│  │  │  │  ├─ hook-bus.ts
│  │  │  │  ├─ registry.ts
│  │  │  │  ├─ executor.ts
│  │  │  │  └─ timeout.ts
│  │  │  ├─ extensions/
│  │  │  │  ├─ plugin/
│  │  │  │  │  ├─ manifest.ts
│  │  │  │  │  ├─ lifecycle.ts
│  │  │  │  │  ├─ permission-scope.ts
│  │  │  │  │  └─ registry.ts
│  │  │  │  ├─ theme/
│  │  │  │  │  ├─ manifest.ts
│  │  │  │  │  ├─ template-resolver.ts
│  │  │  │  │  ├─ settings.ts
│  │  │  │  │  └─ registry.ts
│  │  │  │  └─ compatibility.ts
│  │  │  ├─ audit/
│  │  │  │  ├─ audit-log.ts
│  │  │  │  └─ operation-log.ts
│  │  │  ├─ webhook/
│  │  │  │  ├─ whitelist.ts
│  │  │  │  ├─ signer.ts
│  │  │  │  └─ outbox.ts
│  │  │  └─ render/
│  │  │     ├─ dto-builder.ts
│  │  │     └─ public-projection.ts
│  │  ├─ auth/
│  │  │  ├─ guard.ts
│  │  │  ├─ session-context.ts
│  │  │  └─ permission.ts
│  │  ├─ db/
│  │  │  ├─ client.ts
│  │  │  ├─ tenant-context.ts
│  │  │  └─ transaction.ts
│  │  ├─ dto/
│  │  │  ├─ whitelist.ts
│  │  │  └─ validate.ts
│  │  ├─ errors/
│  │  │  ├─ codes.ts
│  │  │  └─ normalize.ts
│  │  └─ config/
│  │     └─ env.ts
│  └─ tests/
│     ├─ schema.test.ts
│     ├─ publication.test.ts
│     ├─ hooks.test.ts
│     └─ permissions.test.ts
├─ service/                               # 待建：文件、通知、客服等通用支撑
├─ jobs/                                  # 待建：发布、定时下线、索引刷新等定时任务
└─ config/                                # 待建：平台配置与运维
```

目录约束：

| 层 | 允许依赖 | 禁止依赖 |
|---|---|---|
| `routes/` | `lib/`、`@shared-types`、`cloudbaseone/sdk` | 数据库客户端、第三方 SDK 直接调用 |
| `lib/cms/` | `lib/db/`、`lib/auth/`、`lib/dto/`、`@shared-types` | `routes/`、端应用代码 |
| `lib/repository/` | `lib/db/tenant-context.ts` | 手写 SQL 字符串拼接 |
| `lib/hooks/` | 白名单执行器、审计、超时控制 | 动态加载租户任意代码 |
| `lib/render/` | `@shared-types/cms/site` | 面向管理端的内部 DTO |

### 4.5 `apps/` 管理后台目录规划

```text
apps/
├─ index.html
├─ vite.config.ts
└─ src/
   ├─ apps.tsx
   ├─ main.tsx
   ├─ router/
   │  ├─ index.tsx                        # 已存在：总路由
   │  ├─ admin.tsx                        # 已存在：后台路由与菜单元数据
   │  └─ cms.ts                           # 待建：CMS 路由元数据，供 admin.tsx 汇总
   ├─ layout/
   │  ├─ AdminLayout.tsx
   │  ├─ AdminAuthGate.tsx
   │  └─ RequirePermission.tsx
   ├─ components/
   │  ├─ shared/
   │  │  ├─ AppPage.tsx
   │  │  ├─ DataTable.tsx
   │  │  ├─ LoadingState.tsx
   │  │  ├─ ErrorState.tsx
   │  │  └─ EmptyState.tsx
   │  └─ cms/
   │     ├─ ContentFormRenderer.tsx       # 根据 schema 渲染字段
   │     ├─ BlockEditor.tsx               # 区块编辑器
   │     ├─ RevisionDiff.tsx              # 版本对比
   │     ├─ PublishBar.tsx                # 发布操作条
   │     ├─ MediaPicker.tsx               # 媒体选择器
   │     └─ StatusBadge.tsx               # 内容状态展示
   ├─ features/
   │  ├─ categories/                      # 已存在
   │  ├─ dashboard/                       # 已存在，后续替换占位
   │  └─ cms/                             # 待建：CMS 功能模块
   │     ├─ overview/
   │     ├─ content-types/
   │     ├─ documents/
   │     ├─ editor/
   │     ├─ revisions/
   │     ├─ media/
   │     ├─ menus/
   │     ├─ taxonomies/
   │     ├─ themes/
   │     ├─ plugins/
   │     ├─ settings/
   │     └─ audit/
   ├─ shared/
   │  ├─ api/
   │  │  ├─ endpoints.ts                  # 已存在：端点字典
   │  │  ├─ cms.ts                        # 待建：CMS 端点调用封装
   │  │  └─ domain-map.ts                 # 待建：收敛 FUNCTION_BY_DOMAIN 重复声明
   │  ├─ context/
   │  ├─ hooks/
   │  └─ utils/
   └─ types/
```

目录约束：

- `features/cms/*` 每个模块只负责页面、hooks 和局部状态，不直接写 SQL、不直接调用数据库。
- 复杂表单状态优先使用 `useReducer`，避免临时 `eslint-disable`。
- `shared/api/cms.ts` 是 CMS 端点调用唯一入口。
- `router/cms.ts` 只导出 `AdminRouteMeta[]`，由 `router/admin.tsx` 合并，不在页面内注册菜单。
- 组件目录按“通用后台组件”和“CMS 专用组件”分离，避免 shadcn 产物被业务污染。

### 4.6 `website/` 目录规划

```text
website/
├─ index.html
├─ vite.config.ts
├─ config.example.json
└─ src/
   ├─ main.tsx
   ├─ prerender.tsx
   ├─ router.tsx
   ├─ styles.css
   ├─ server/
   │  ├─ content-source.ts                # 已存在：构建期内容源唯一入口
   │  ├─ cms-source.ts                    # 待建：从 CMS 公开 API/快照读取内容
   │  ├─ dto-adapter.ts                   # 待建：CMS DTO → 现有站点 DTO
   │  ├─ prerender-paths.ts               # 待建：动态生成 PRERENDER_PATHS
   │  └─ theme-loader.ts                  # 待建：按主题解析模板与区块
   ├─ content/                            # 已存在：迁移后降级为 fixture/seed
   │  ├─ site-pages.ts
   │  ├─ pricing-plans.ts
   │  ├─ help-articles.ts
   │  ├─ tenant-pages.ts
   │  └─ articles.ts
   ├─ themes/
   │  └─ base/                            # 待建：基础主题
   │     ├─ theme.json
   │     ├─ templates/
   │     │  ├─ article-[slug].tsx
   │     │  ├─ article.tsx
   │     │  ├─ page.tsx
   │     │  └─ index.tsx
   │     ├─ blocks/
   │     │  ├─ hero.tsx
   │     │  ├─ feature-grid.tsx
   │     │  ├─ text.tsx
   │     │  ├─ stats.tsx
   │     │  └─ cta.tsx
   │     └─ styles/
   │        └─ theme.css
   ├─ components/
   │  ├─ ClientOnly.tsx
   │  ├─ SiteLayout.tsx
   │  ├─ SiteSections.tsx
   │  ├─ PriceTable.tsx
   │  ├─ TenantShowcase.tsx
   │  ├─ ArticleView.tsx
   │  └─ ContactForm.tsx
   └─ pages/
      ├─ HomePage.tsx
      ├─ SiteAboutPage.tsx
      ├─ HelpPage.tsx
      ├─ PricingPage.tsx
      ├─ ContactPage.tsx
      ├─ TenantPage.tsx
      └─ ArticlePage.tsx
```

目录约束：

- `website/src/content/*.ts` 在 CMS 接管后只作为 fixture、种子数据与回归样例。
- `content-source.ts` 保持“页面 loader 唯一取数入口”职责，内部可切换静态源或 CMS 源。
- `cms-source.ts` 只允许在构建期使用，不进入客户端产物。
- 主题代码必须构建期编译；租户不能上传任意主题代码。
- `prerender-paths.ts` 从已发布内容生成静态路径，避免维护第二份路径数组。

### 4.7 `database/` 目录规划

```text
database/
├─ migrations/
│  ├─ 0001_create_posts.sql                 # 文章、页面、修订、菜单项等统一内容表
│  ├─ 0002_create_postmeta.sql              # 内容元数据，承载 schema/SEO/区块/租户扩展字段
│  ├─ 0003_create_terms.sql                 # 分类术语主表
│  ├─ 0004_create_term_taxonomy.sql         # 分类法定义与术语层级
│  ├─ 0005_create_term_relationships.sql    # 内容与分类术语关系
│  ├─ 0006_create_termmeta.sql              # 分类术语扩展元数据
│  ├─ 0007_create_users.sql                 # 后台用户与 CloudBase Auth uid 映射
│  ├─ 0008_create_usermeta.sql              # 用户偏好、能力范围与扩展属性
│  ├─ 0009_create_options.sql               # 站点设置、主题设置、插件设置、内容类型定义
│  ├─ 0010_create_uploads.sql               # 上传文件主表
│  ├─ 0011_create_uploadmeta.sql            # 上传元数据，如尺寸、缩略图、校验值
│  ├─ 0012_create_cms_audit_log.sql         # 内容、用户、设置、插件、主题操作审计
│  └─ 0013_create_cms_webhook_outbox.sql    # 外部扩展事件投递
├─ rls/
│  ├─ all_core_tables_tenant_isolation.sql  # posts/postmeta/terms/term_taxonomy/term_relationships/termmeta/users/usermeta/options/uploads/uploadmeta 租户隔离
│  ├─ posts_public_read.sql                 # 公开读仅允许 published + public
│  └─ platform_admin.sql                    # 平台管理员跨租户只读/治理策略
├─ indexes/
│  ├─ posts_query.sql                       # tenant/site/type/status/name/published_at
│  ├─ postmeta_query.sql                    # tenant/post/meta_key
│  ├─ taxonomy_query.sql                    # tenant/taxonomy/slug/parent/count
│  ├─ term_relationships_query.sql          # tenant/object_id/term_taxonomy_id
│  ├─ options_query.sql                     # tenant/site/option_name/autoload
│  ├─ uploads_query.sql                     # tenant/site/mime/status
│  └─ cms_audit_query.sql
├─ seeds/
│  ├─ cms_taxonomies.sql                    # 写入 category/tag/help_group 等分类法
│  ├─ cms_content_types.sql                 # 写入 options.option_name = cms.content_type.*
│  ├─ cms_block_types.sql                   # 写入 options.option_name = cms.block_type.*
│  ├─ cms_theme_registry.sql                # 写入 options.option_name = cms.theme.*
│  ├─ cms_plugin_registry.sql               # 写入 options.option_name = cms.plugin.*
│  └─ website_static_content.ts             # 静态内容转 posts/postmeta/分类关系/upload 种子
├─ fixtures/
│  ├─ article.json
│  ├─ site-page.json
│  ├─ help-article.json
│  ├─ tenant-page.json
│  └─ taxonomies.json
├─ checks/
│  ├─ verify_rls.sql
│  ├─ verify_migration_checksum.sql
│  ├─ verify_meta_key_whitelist.sql
│  ├─ verify_term_relationship.sql
│  └─ verify_public_projection.sql
└─ README.md
```

目录约束：

- 数据库核心表采用 WordPress 风格：`posts`、`postmeta`、`terms`、`term_taxonomy`、`term_relationships`、`termmeta`、`users`、`usermeta`、`options`、`uploads`、`uploadmeta`。
- WordPress 原生并不把上传文件作为独立核心表，而是用 `post_type = attachment` 的 `posts` + `postmeta` 表达；本方案按需求显式拆出 `uploads` / `uploadmeta`，但保留 WordPress 的“主表 + 元数据表”范式。
- 内容分类采用 WordPress 三表模型：`terms` 存术语本体，`term_taxonomy` 存分类法与层级，`term_relationships` 存内容与术语关系；`termmeta` 存分类扩展字段。
- 内容类型、区块类型、主题注册、插件注册、租户站点设置统一放入 `options`，通过 `option_name` 命名空间隔离，不再单独建 `cms_content_type`、`cms_theme`、`cms_plugin` 等首期表。
- 修订采用 WordPress 思路：写入 `posts`，`post_type = revision`，`post_parent` 指向原文；修订字段写入 `postmeta`。
- 菜单项采用 WordPress 思路：写入 `posts`，`post_type = nav_menu_item`，`menu_order` 控制排序，菜单归属与跳转目标写入 `postmeta`；若菜单需要按术语分组，可复用 `term_taxonomy.taxonomy = 'nav_menu'`。
- 迁移文件按数字顺序执行，已执行迁移禁止修改，只能新增迁移。
- RLS 策略单独存放，便于审计与回归验证；种子数据必须可重复执行。
- `website_static_content.ts` 负责把现有静态内容转换为种子，不直接写业务运行时代码。
- 所有 SQL 必须通过参数化查询执行；迁移脚本中的固定 DDL 例外，不含用户输入。

### 4.8 `scripts/` 目录规划

```text
scripts/
├─ prerender-website.mjs                  # 已存在
├─ cms-migrate-content.mjs                # 待建：旧静态内容导入 PG
├─ cms-snapshot-export.mjs                # 待建：从 CMS 环境导出结构/内容快照
├─ cms-snapshot-apply.mjs                 # 待建：将快照导入目标环境
├─ cms-recipe-plan.mjs                    # 待建：按项目配方生成合并计划
├─ cms-recipe-apply.mjs                   # 待建：按合并计划幂等应用内容套件
├─ cms-validate-schema.mjs                # 待建：校验内容类型 schema
├─ cms-generate-types.mjs                 # 待建：生成端点契约
├─ cms-check-routes.mjs                   # 待建：校验网关/函数路由
└─ cms-build-manifest.mjs                 # 待建：生成主题与插件构建清单
```

脚本约束：

- 脚本只读取 `.env` 中的配置，不硬编码环境 ID、密钥、桶名。
- 快照与配方脚本默认 dry-run，必须显式确认后才写入数据库。
- 导入脚本支持 checksum 校验，避免重复导入覆盖后台手工编辑内容。
- 构建脚本不得把服务端密钥写入前端产物。

### 4.9 `__tests__/` 目录规划

```text
__tests__/
├─ unit/
│  └─ cms/
│     ├─ schema.test.ts
│     ├─ status-machine.test.ts
│     ├─ hook-bus.test.ts
│     ├─ manifest.test.ts
│     └─ dto-adapter.test.ts
├─ integration/
│  └─ cms/
│     ├─ content-crud.test.ts
│     ├─ publish-flow.test.ts
│     ├─ media-reference.test.ts
│     └─ menu-tree.test.ts
├─ contract/
│  └─ cms/
│     ├─ admin-cms.endpoints.test.ts
│     ├─ public-cms.endpoints.test.ts
│     └─ api-envelope.test.ts
├─ security/
│  └─ cms/
│     ├─ rls-tenant-isolation.test.ts
│     ├─ permission-guard.test.ts
│     ├─ public-read.test.ts
│     └─ plugin-scope.test.ts
├─ e2e/
│  └─ cms/
│     ├─ article-publish.test.ts
│     ├─ theme-switch.test.ts
│     └─ plugin-activate.test.ts
├─ performance/
│  └─ cms/
│     ├─ document-list.test.ts
│     └─ public-render.test.ts
└─ fixtures/
   └─ cms/
      ├─ content-types.json
      ├─ documents.json
      ├─ plugins.json
      └─ themes.json
```

测试约束：

- 每项测试独立展示通过/失败结果。
- 权限与 RLS 负向用例必须通过。
- 契约测试必须覆盖所有 CMS 端点。
- 插件与主题测试必须覆盖 Manifest 兼容性和停用后的钩子失效。

### 4.10 `deploy/` 与 `cloudrun/` 目录规划

```text
cloudrun/
└─ display-ws/                            # 待建/保持规划：外向屏 WebSocket 常驻服务

deploy/
├─ cloudbase/
│  ├─ functions.env.example
│  └─ gateway-routes.json
├─ cdn/
│  ├─ cache-rules.json
│  └─ security-headers.json
└─ scripts/
   ├─ verify-routes.mjs
   └─ purge-cdn.mjs
```

部署约束：

- CMS 发布后通过 `internal.cms.reindex` 或 `cms.publish.after` 触发预渲染与 CDN 刷新。
- 网关路由校验继续执行通配域名、`WEB_SCF`、`EnablePathTransmission` 统一规则。
- 安全响应头配置纳入部署产物检查。

### 4.11 阶段化目录落点

| 阶段 | 新增/调整目录 | 关键文件 |
|---|---|---|
| C0 | `docs/02-架构与设计/`、`packages/shared-types/cms/`、`webian-cms-content-kits/kits/core/schema/` | 本方案、`content.ts`、`extension.ts`、`hook.ts`、`permission.ts`、内容套件 schema |
| C1 | `cloudfunctions/content/`、`database/migrations/`、`database/rls/` | CMS 路由、schema 仓库、RLS 策略 |
| C2 | `apps/src/features/cms/`、`apps/src/components/cms/`、`website/src/server/` | 内容列表、编辑器、媒体库、`cms-source.ts`、`dto-adapter.ts` |
| C3 | `cloudfunctions/content/lib/cms/hooks/`、`extensions/`、`website/src/themes/` | Hook 总线、插件/主题注册、基础主题 |
| C4 | `database/seeds/`、`deploy/`、`__tests__/security/cms/` | 插件白名单、审计、限流、CDN、安全测试 |
| C5 | `scripts/`、`database/fixtures/`、`cms-content/` | 静态内容迁移脚本、快照/配方脚本、二次开发项目内容目录 |
| C6 | `deploy/`、`__tests__/performance/cms/`、`docs/` | CI、Runbook、性能报告、扩展开发指南 |

### 4.12 CMS 内容套件与项目内容目录规划

#### 4.12.1 设计背景

前序方案曾在框架源码内设计 `cms-presets/base + overlays`，但该方式仍有边界问题：二次开发内容虽然放在独立目录，却仍然位于框架源码树内，升级、私有化和权限边界不够干净。

参考 GitHub 同类项目后，本方案调整为**框架源码 / 内容套件 / 项目内容**三层分离：

| 项目 | 成熟做法 | 本方案借鉴 |
|---|---|---|
| [WordPress/wordpress-develop](https://github.com/WordPress/wordpress-develop) | `twentytwentyfive/patterns/` 存放主题 Pattern，`theme.json` 存放设计配置 | 预设页面/区块归属主题或内容套件，不进入 CMS 核心 |
| [Statamic starter-kit-cool-writings](https://github.com/statamic/starter-kit-cool-writings) | Starter Kit 独立仓库，含 `content/collections`、`content/taxonomies`、`starter-kit.yaml` | 内容预设作为独立 Starter Kit / Content Kit |
| [Strapi starters-and-templates](https://github.com/strapi/starters-and-templates) | 模板中包含 `template/data/data.json` 与 `data/uploads/` | 初始数据属于项目模板，不属于框架核心 |
| [Payload template-website](https://github.com/payloadcms/template-website) | `src/seed/` 下存在 `home.ts`、`post-1.ts`、`course.ts` 和图片资源 | Seed 脚本属于应用模板工程 |
| [Directus](https://github.com/directus/directus) | 结构/配置可通过 snapshot 导出导入 | 结构配置使用快照，业务内容使用内容包 |

结论：**框架源码不存放业务预设内容；预设内容以独立内容套件包分发；二次开发项目只维护自己的内容目录。**

#### 4.12.2 三层分离架构

```text
1. 框架源码仓库
   webian-merchant-cloudbase/
   只放 CMS core、契约、通用能力、迁移、测试、文档。

2. 内容套件仓库 / pnpm 包
   webian-cms-content-kits/
   放可复用的结构配置、示例内容、主题配置、媒体资产。

3. 二次开发项目
   merchant-project/
   选择内容套件，并在项目自己的 cms-content/ 目录维护私有内容。
```

核心原则：

1. **框架源码不含业务内容**。
2. **内容套件可版本化、可复用、可独立升级**。
3. **项目内容只属于项目，不进入框架仓库**。
4. **结构配置、初始内容、媒体资产分开管理**。
5. **后台运行数据仍以数据库为准，内容套件只负责初始化和升级**。

#### 4.12.3 内容套件仓库目录

```text
webian-cms-content-kits/
├─ package.json
├─ README.md
├─ kits/
│  ├─ core/
│  │  ├─ kit.json                         # 套件元信息、版本、依赖、兼容范围
│  │  ├─ schema/
│  │  │  ├─ content-types/
│  │  │  ├─ block-types/
│  │  │  ├─ taxonomies/
│  │  │  └─ options/
│  │  ├─ content/
│  │  │  ├─ pages/
│  │  │  ├─ articles/
│  │  │  ├─ help-articles/
│  │  │  └─ tenant-pages/
│  │  ├─ terms/
│  │  ├─ menus/
│  │  ├─ media/
│  │  ├─ assets/
│  │  │  ├─ images/
│  │  │  ├─ icons/
│  │  │  └─ files/
│  │  └─ snapshots/
│  │     ├─ schema.snapshot.json          # 结构快照：内容类型/区块/分类法/配置
│  │     └─ demo-content.snapshot.json    # 示例内容快照
│  └─ retail-starter/
│     ├─ kit.json
│     ├─ schema/
│     ├─ content/
│     ├─ terms/
│     ├─ menus/
│     ├─ media/
│     └─ assets/
└─ scripts/
   ├─ validate-kit.mjs                    # 校验 kit.json 与文件结构
   ├─ pack-kit.mjs                        # 打包为可发布 npm 包
   └─ verify-checksum.mjs                 # 校验套件内容完整性
```

`kit.json` 示例字段：

| 字段 | 说明 |
|---|---|
| `id` | 套件唯一 ID，如 `webian.retail-starter` |
| `name` | 展示名 |
| `version` | 语义化版本 |
| `minCoreVersion` / `maxCoreVersion` | 兼容的 CMS 核心版本 |
| `dependencies` | 依赖的其他套件 ID |
| `includes` | 包含哪些部分：`schema`、`content`、`media`、`menus` |
| `strategy` | 默认应用策略 |

#### 4.12.4 二次开发项目目录

```text
merchant-project/
├─ cms.config.ts                          # 选择使用的 content kit 与 profile
├─ cms-content/                           # 项目私有内容，不进入框架源码
│  ├─ recipe.json                         # 当前项目的内容配方
│  ├─ schema/
│  │  ├─ content-types/
│  │  ├─ block-types/
│  │  └─ taxonomies/
│  ├─ content/
│  │  ├─ pages/
│  │  ├─ articles/
│  │  └─ help-articles/
│  ├─ terms/
│  ├─ menus/
│  ├─ media/
│  ├─ assets/
│  └─ overrides.json                      # 对已选 content kit 的覆盖规则
├─ cms-generated/                         # 合并产物，不入库
│  ├─ plan.json
│  ├─ merged-content.json
│  └─ checksums.json
└─ package.json                           # 依赖 @webian/cms-content-kits
```

说明：

- `cms.config.ts` 决定“使用哪些套件、启用哪个 profile、是否加载项目私有内容”。
- `cms-content/` 是二次开发唯一允许修改的内容目录。
- `cms-generated/` 由工具生成，不手工维护，不入库。
- 私有客户内容可只存在于项目仓库，不进入框架仓库和内容套件仓库。

#### 4.12.5 三种使用模式

| 模式 | 适用场景 | 做法 |
|---|---|---|
| Starter Kit 模式 | 新项目从模板开始 | `pnpm create webian-cms my-site --template retail-starter` |
| 依赖包模式 | 已有项目继续演进 | `pnpm add @webian/cms-content-kits`，项目内用 `cms.config.ts` 选择套件 |
| 快照导入模式 | 环境迁移、灾备、从生产环境复制配置 | `cms-snapshot-export` 导出，`cms-snapshot-apply` 导入 |

推荐模式：**依赖包模式**。它兼顾框架独立升级、内容套件复用和项目私有内容隔离。

#### 4.12.6 内容分层与导入策略

| 类型 | 示例 | 存储形式 | 导入策略 |
|---|---|---|---|
| 结构配置 | 内容类型、区块类型、分类法、主题配置 | `schema.snapshot.json` | `upsert` |
| 初始内容 | 首页、帮助页、示例文章、菜单 | Markdown / JSON | `createOnly` |
| 媒体资产 | 图片、图标、附件 | 文件 + manifest | checksum 去重 |
| 项目私有内容 | 客户文章、租户页面、定制菜单 | `cms-content/` 文件 | 按项目配方导入 |
| 运行数据 | 后台编辑后的内容、发布状态、审计 | 数据库 | 只在安装/升级时由套件初始化，运行后以数据库为准 |

覆盖优先级：

```text
content kit schema < content kit content < project recipe < cms-content/overrides.json < 本地环境变量
```

合并规则：

1. 所有套件项使用 `kind + code/slug` 作为稳定键，不使用数据库自增 ID。
2. `content-types`、`block-types`：同 code 覆盖整份 schema。
3. `taxonomies`、`terms`：按 code/slug upsert。
4. `documents`：默认 `createOnly`，后台编辑过的内容默认不覆盖。
5. `options`：按 `option_name` 深度合并，敏感配置只写引用名。
6. `menus`：按 menu code upsert，菜单项按 slug 合并。
7. `media`：按 `file_key` 与 checksum 去重。
8. 强制覆盖必须显式授权，并写入 `cms_audit_log`。

#### 4.12.7 与数据库表的映射

| 来源目录 | 数据库落点 |
|---|---|
| `schema/content-types/` | `options.option_name = cms.content_type.<code>` |
| `schema/block-types/` | `options.option_name = cms.block_type.<code>` |
| `schema/taxonomies/` | `term_taxonomy` |
| `terms/` | `terms`、`term_taxonomy`、`termmeta`、`term_relationships` |
| `content/` | `posts`、`postmeta`、`term_relationships` |
| `menus/` | `posts.post_type = nav_menu_item`、`postmeta`、可选 `nav_menu` 分类术语 |
| `schema/options/` | `options` |
| `snapshots/schema.snapshot.json` | 内容类型、区块类型、分类法、配置项整体导入 |
| `media/` / `assets/` | `uploads`、`uploadmeta`，文件上传到云存储 |

#### 4.12.8 建议命令

| 命令 | 用途 |
|---|---|
| `pnpm cms:kit:validate` | 校验内容套件结构与 `kit.json` |
| `pnpm cms:kit:pack` | 打包内容套件 |
| `pnpm cms:recipe:plan` | 输出将新增、更新、跳过、冲突的套件项 |
| `pnpm cms:recipe:apply` | 按项目配方幂等应用内容套件 |
| `pnpm cms:snapshot:export` | 从 CMS 环境导出结构/内容快照 |
| `pnpm cms:snapshot:apply` | 将快照导入目标环境 |

#### 4.12.9 `.gitignore` 建议

```text
cms-generated/
cms-content/**/.env
cms-content/assets/private/
```

说明：

- `cms-content/` 是否入库由项目自行决定：
  - 需要版本管理的定制内容，提交到项目仓库；
  - 客户私有内容，放到独立私有仓库或本地目录；
  - 无论哪种方式，都不进入框架源码仓库。
- 内容套件仓库必须入库并版本化，按包发布。
- 框架源码仓库不包含任何业务内容套件实体文件。

---

## 5. 目标架构与核心模块划分

### 5.1 架构原则

| 原则 | 落地方式 |
|---|---|
| 契约先行 | 内容 schema、扩展 Manifest、钩子名、权限码、错误码统一进 `packages/shared-types/cms/` |
| 核心最小 | 核心只做内容类型、文档、修订、发布、媒体、菜单、扩展注册；营销、广告、推送作为上层业务模块 |
| 多租户强隔离 | 所有内容数据带 `tenant_id`，站点级数据带 `site_id`，DB RLS + 云函数统一上下文 |
| 扩展受控 | 插件分级执行；默认配置型扩展，受信插件需平台审核与白名单 |
| 静态发布友好 | CMS 写侧在云函数，读侧通过 `content-source.ts` 适配预渲染与公开 API |
| 不重复造轮子 | 复用现有 API 包络、requestId、shadcn、路由元数据、React Query、预渲染脚本 |

### 5.2 核心模块

| 层 | 模块 | 职责 | 目录 |
|---|---|---|---|
| 契约层 | CMS 契约 | 内容类型 schema DTO、渲染 DTO、扩展 Manifest、Hook 名、权限码 | `packages/shared-types/cms/` |
| 内核层 | 内容类型注册 | 定义类型、字段、校验规则、区块注册表、schema 版本 | `cloudfunctions/content/lib/cms/schema/` |
| 内核层 | 文档仓库 | `posts` / `postmeta` CRUD、查询、引用完整性、状态流转 | `cloudfunctions/content/lib/cms/repository/` |
| 内核层 | 修订与发布 | `post_type = revision` 快照、发布指针、回滚、定时发布 | `cloudfunctions/content/lib/cms/revision/`、`publication/` |
| 内核层 | 分类、媒体与菜单 | `terms` / `term_taxonomy` / `term_relationships` / `termmeta` 分类体系，`uploads` / `uploadmeta` 媒体资产，`posts.post_type = nav_menu_item` 菜单树 | `cloudfunctions/content/lib/cms/media/`、`menu/`、`taxonomy/` |
| 扩展层 | Hook 总线 | Action/Filter、优先级、超时、审计、执行白名单 | `cloudfunctions/content/lib/cms/hooks/` |
| 扩展层 | 插件注册 | Manifest 校验、安装/启用/停用/卸载、权限范围；注册信息存 `options` | `cloudfunctions/content/lib/cms/extensions/plugin/` |
| 扩展层 | 主题系统 | 主题 Manifest、模板层级、主题设置、租户选主题；配置存 `options` | `cloudfunctions/content/lib/cms/extensions/theme/` |
| API 层 | CMS 端点 | `admin.cms.*`、`public.cms.*`、`internal.cms.*` | `cloudfunctions/content/routes/` |
| 管理端 | CMS 后台 | 内容列表/编辑/发布、媒体库、菜单、主题、插件、站点设置 | `apps/src/features/cms/` |
| 发布层 | 内容源适配 | 将 CMS 公开内容转换为现有 DTO，供官网与预渲染使用 | `website/src/server/content-source.ts` |
| 治理层 | 审计与质量 | 审计日志、限流、配额、契约测试、权限负向测试 | `__tests__/`、`cloudfunctions/content/lib/cms/audit/` |

---

## 6. 内容模型与数据存储设计

### 6.1 存储选型

沿用文档既定技术栈：**CloudBase PostgreSQL + RLS + `tenant_id`**。数据模型参考 WordPress 的“主表 + 元数据表 + 设置表 + 分类关系表”范式，使用以下十一张核心表：

| 核心表 | WordPress 对应 | CMS 用途 |
|---|---|---|
| `posts` | `wp_posts` | 文章、页面、帮助文章、套餐、租户页、广告位、运营位、菜单项、修订统一存储 |
| `postmeta` | `wp_postmeta` | 内容类型扩展字段、区块 JSON、SEO、发布配置、来源信息 |
| `terms` | `wp_terms` | 分类、标签、帮助分组、菜单分组等术语本体 |
| `term_taxonomy` | `wp_term_taxonomy` | 分类法定义、术语描述、父子层级与计数 |
| `term_relationships` | `wp_term_relationships` | 内容与分类术语的多对多关系 |
| `termmeta` | `wp_termmeta` | 分类术语扩展字段，如图标、颜色、SEO、排序权重 |
| `users` | `wp_users` | 后台用户主表，与 CloudBase Auth uid 映射 |
| `usermeta` | `wp_usermeta` | 用户偏好、能力范围、租户/门店扩展属性 |
| `options` | `wp_options` | 站点设置、主题设置、插件设置、内容类型定义、区块类型定义 |
| `uploads` | WordPress 附件模型显式拆表 | 上传文件主表，文件本体存云存储 |
| `uploadmeta` | WordPress 附件元数据显式拆表 | 图片尺寸、缩略图、checksum、变体信息 |

约束：

- 所有 SQL 通过 `app.rdb()` 参数化查询，禁止 SQL 拼接。
- 事务开始注入租户上下文，例如 `SET LOCAL app.current_tenant`。
- 前端不得直连数据库。
- 公开读接口只允许读取 `post_status = 'published'` 且 `visibility = 'public'` 的内容。
- 元数据使用 `jsonb` 存储；高频筛字段使用生成列或独立列 + GIN/B-tree 索引。
- 内容分类使用 WordPress 三表模型，不在 `postmeta` 中维护多值分类；`postmeta` 只保留兼容单值标记。
- WordPress 原生通过 `posts` + `postmeta` 表达附件；本方案按需求拆出 `uploads` / `uploadmeta`，但保持“主表 + 元数据表”范式。
- 不复制 WordPress 的鉴权和密码字段；用户凭证由 CloudBase Auth 管理，`users` 只保存业务资料与 uid 映射。

### 6.2 核心表设计

#### 6.2.1 `posts`

| 字段 | 类型建议 | 说明 |
|---|---|---|
| `id` | `bigint generated always as identity` | 主键 |
| `tenant_id` | `bigint` | 租户隔离必填字段 |
| `site_id` | `bigint` | 站点隔离字段，官网/租户单页/未来多站点 |
| `post_author` | `bigint` | 作者用户 ID，关联 `users.id` |
| `post_date` | `timestamptz` | 创建时间 |
| `post_modified` | `timestamptz` | 最后修改时间 |
| `post_content` | `text` | 正文，文章 Markdown/HTML 或页面序列化内容 |
| `post_title` | `text` | 标题 |
| `post_excerpt` | `text` | 摘要 |
| `post_status` | `varchar(32)` | `draft`、`review`、`rejected`、`scheduled`、`published`、`unpublished`、`archived`、`trash`、`inherit` |
| `post_name` | `varchar(200)` | slug；同一租户、站点、类型下唯一 |
| `post_parent` | `bigint` | 父级 ID；修订指向原文，菜单项可指向父菜单项 |
| `menu_order` | `integer` | 排序；菜单项和置顶内容使用 |
| `post_type` | `varchar(32)` | `article`、`site_page`、`help_article`、`pricing_plan`、`tenant_page`、`ad_slot`、`operation_position`、`nav_menu_item`、`revision` |
| `post_mime_type` | `varchar(128)` | 兼容附件语义；常规内容为空 |
| `visibility` | `varchar(16)` | `public`、`tenant`、`private` |
| `schema_version` | `integer` | 当前内容使用的 schema 版本 |
| `published_at` | `timestamptz` | 发布时间；未发布为空 |
| `created_by` / `updated_by` | `bigint` | 创建/更新用户 |
| `comment_count` | `integer` | 兼容 WordPress 字段；首期固定为 0 |

索引建议：

- `(tenant_id, site_id, post_type, post_status, published_at desc)`
- `(tenant_id, site_id, post_type, post_name)` 唯一索引
- `(tenant_id, post_parent, post_type)`，用于修订与父子结构
- `post_title` 可建立 trigram 索引，支持后台搜索

#### 6.2.2 `postmeta`

| 字段 | 类型建议 | 说明 |
|---|---|---|
| `meta_id` | `bigint generated always as identity` | 主键 |
| `tenant_id` | `bigint` | 租户隔离必填字段 |
| `post_id` | `bigint` | 关联 `posts.id` |
| `meta_key` | `varchar(191)` | 元数据键，受白名单约束 |
| `meta_value` | `jsonb` | 元数据值，支持字符串、数字、布尔、数组、对象 |
| `meta_type` | `varchar(32)` | `string`、`number`、`boolean`、`json`、`reference` |
| `created_at` / `updated_at` | `timestamptz` | 时间戳 |

约定：

- `(tenant_id, post_id, meta_key)` 建唯一索引；相比 WordPress 允许多值 meta，本方案首期限制单键单值以降低歧义。
- 内部保留键以 `_` 开头，如 `_published_revision_id`、`_source_post_id`、`_schema_version`。
- 核心键以 `cms.` 开头，如 `cms.sections`、`cms.entitlements`、`cms.tenant_code`。
- 主题键以 `theme.` 开头，插件键以 `plugin.<plugin_code>.` 开头。
- 高频筛选字段必须从 `postmeta` 提升为 `posts` 独立列或生成列。

#### 6.2.3 `terms`

| 字段 | 类型建议 | 说明 |
|---|---|---|
| `term_id` | `bigint generated always as identity` | 主键 |
| `tenant_id` | `bigint` | 租户隔离必填字段 |
| `name` | `varchar(191)` | 分类/标签/分组显示名 |
| `slug` | `varchar(191)` | URL 或程序引用标识 |
| `term_group` | `bigint` | 兼容 WordPress 字段；首期固定为 0 |
| `created_at` / `updated_at` | `timestamptz` | 时间戳 |

约定：

- `(tenant_id, slug)` 建唯一索引，避免同一租户下术语标识冲突。
- `terms` 只存术语本体，不直接表达“属于哪个分类法”；分类法归属由 `term_taxonomy` 承担。
- 同一术语如需同时用于多个分类法，应创建多条 `term_taxonomy` 记录。

#### 6.2.4 `term_taxonomy`

| 字段 | 类型建议 | 说明 |
|---|---|---|
| `term_taxonomy_id` | `bigint generated always as identity` | 主键，供 `term_relationships` 引用 |
| `tenant_id` | `bigint` | 租户隔离必填字段 |
| `term_id` | `bigint` | 关联 `terms.term_id` |
| `taxonomy` | `varchar(32)` | 分类法 code，如 `category`、`post_tag`、`help_group`、`nav_menu` |
| `description` | `text` | 分类描述 |
| `parent` | `bigint` | 父级 `term_taxonomy_id`，0 表示根级 |
| `count` | `integer` | 关联内容数，发布/下线时由服务端维护 |
| `created_at` / `updated_at` | `timestamptz` | 时间戳 |

约定：

- `(tenant_id, term_id, taxonomy)` 建唯一索引。
- 首期分类法白名单：`category`、`post_tag`、`help_group`、`nav_menu`。
- `category` 和 `help_group` 允许层级；`post_tag` 不要求层级。
- `nav_menu` 可把菜单分组作为术语管理，具体菜单项仍存 `posts.post_type = nav_menu_item`。

#### 6.2.5 `term_relationships`

| 字段 | 类型建议 | 说明 |
|---|---|---|
| `tenant_id` | `bigint` | 租户隔离必填字段 |
| `object_id` | `bigint` | 关联 `posts.id` |
| `term_taxonomy_id` | `bigint` | 关联 `term_taxonomy.term_taxonomy_id` |
| `term_order` | `integer` | 兼容 WordPress 字段，用于同内容多分类排序 |

约定：

- 主键为 `(tenant_id, object_id, term_taxonomy_id)`。
- 一条内容可以关联多个分类术语；一个术语也可以关联多条内容。
- 删除内容时必须同步清理关系；删除术语前必须检查关系引用。
- 公开查询按 `posts.id → term_relationships → term_taxonomy → terms` 链路读取，不从 `postmeta` 拼分类。

#### 6.2.6 `termmeta`

| 字段 | 类型建议 | 说明 |
|---|---|---|
| `termmeta_id` | `bigint generated always as identity` | 主键 |
| `tenant_id` | `bigint` | 租户隔离必填字段 |
| `term_id` | `bigint` | 关联 `terms.term_id` |
| `meta_key` | `varchar(191)` | 分类元数据键 |
| `meta_value` | `jsonb` | 分类元数据值 |
| `created_at` / `updated_at` | `timestamptz` | 时间戳 |

约定：

- `(tenant_id, term_id, meta_key)` 建唯一索引。
- 常见键：`cms.icon`、`cms.color`、`cms.seo_title`、`cms.seo_description`、`cms.sort_weight`、`theme.*`、`plugin.<plugin_code>.*`。
- 分类字段原则上存 `termmeta`；高频筛字段应提升为 `terms` 或 `term_taxonomy` 独立列。

#### 6.2.7 `users`

| 字段 | 类型建议 | 说明 |
|---|---|---|
| `id` | `bigint generated always as identity` | 主键 |
| `tenant_id` | `bigint` | 租户隔离字段；平台用户使用独立平台域策略 |
| `cloudbase_uid` | `varchar(191)` | CloudBase Auth uid，认证真源 |
| `user_scope` | `varchar(16)` | `platform`、`tenant` |
| `user_login` | `varchar(191)` | 登录名 |
| `user_nicename` | `varchar(191)` | 展示别名 |
| `user_email` | `varchar(191)` | 邮箱 |
| `user_url` | `text` | 个人/企业链接 |
| `user_registered` | `timestamptz` | 注册时间 |
| `user_status` | `smallint` | 状态位，如正常、禁用 |
| `display_name` | `varchar(191)` | 展示名 |

约束：

- 不存 `user_pass`；密码、验证码、OAuth 身份均由 CloudBase Auth 承担。
- `(tenant_id, cloudbase_uid)` 唯一。
- `(tenant_id, user_login)` 唯一。
- 角色与权限优先来自服务端会话和 `usermeta`，前端不传角色。

#### 6.2.8 `usermeta`

| 字段 | 类型建议 | 说明 |
|---|---|---|
| `umeta_id` | `bigint generated always as identity` | 主键 |
| `tenant_id` | `bigint` | 租户隔离必填字段 |
| `user_id` | `bigint` | 关联 `users.id` |
| `meta_key` | `varchar(191)` | 用户元数据键 |
| `meta_value` | `jsonb` | 用户元数据值 |
| `created_at` / `updated_at` | `timestamptz` | 时间戳 |

约定：

- `(tenant_id, user_id, meta_key)` 唯一。
- 角色范围可用 `cms.role_codes`、门店范围可用 `cms.store_ids`。
- 编辑器偏好可用 `cms.editor_preferences`。
- 插件用户设置使用 `plugin.<plugin_code>.*`。

#### 6.2.9 `options`

| 字段 | 类型建议 | 说明 |
|---|---|---|
| `option_id` | `bigint generated always as identity` | 主键 |
| `tenant_id` | `bigint` | 租户隔离字段；平台级配置使用平台域策略 |
| `site_id` | `bigint` | 站点隔离；为空或 0 表示租户级全局配置 |
| `option_name` | `varchar(191)` | 配置键，受命名空间约束 |
| `option_value` | `jsonb` | 配置值 |
| `autoload` | `boolean` | 是否随站点配置预加载 |
| `option_group` | `varchar(64)` | `site`、`cms`、`theme`、`plugin`、`billing`、`system` |
| `is_public` | `boolean` | 是否允许公开接口读取 |
| `is_secret_ref` | `boolean` | 是否仅保存密钥引用；禁止明文密钥 |
| `version` | `integer` | 配置版本号 |
| `updated_at` | `timestamptz` | 更新时间 |

命名空间约定：

| 前缀 | 用途 |
|---|---|
| `cms.content_type.<code>` | 内容类型 schema 定义 |
| `cms.block_type.<code>` | 区块类型 schema 定义 |
| `cms.theme.active` | 当前启用主题 |
| `cms.plugin.<code>.enabled` | 插件启用状态 |
| `plugin.<code>.settings` | 插件配置 |
| `theme.<code>.settings` | 主题配置 |
| `site.*` | 站点标题、描述、语言、备案等设置 |
| `billing.*` | 套餐权益与配额引用 |

约束：

- `(tenant_id, site_id, option_name)` 唯一。
- `is_secret_ref = true` 时，`option_value` 只能存密钥引用名，不得存明文。
- `is_public = true` 的配置必须经过 DTO 白名单才能下发。

#### 6.2.10 `uploads`

| 字段 | 类型建议 | 说明 |
|---|---|---|
| `id` | `bigint generated always as identity` | 主键 |
| `tenant_id` | `bigint` | 租户隔离必填字段 |
| `site_id` | `bigint` | 站点隔离字段 |
| `file_key` | `varchar(512)` | 云存储对象 Key |
| `file_name` | `varchar(255)` | 原始文件名 |
| `file_url` | `text` | 访问 URL 或签名 URL 生成依据 |
| `storage_provider` | `varchar(32)` | 首期为 `cloudbase_storage` |
| `bucket` | `varchar(191)` | 桶名 |
| `mime_type` | `varchar(128)` | MIME 类型，上传时校验 |
| `size_bytes` | `bigint` | 文件大小 |
| `width` / `height` | `integer` | 图片尺寸；非图片为空 |
| `sha256` | `varchar(64)` | 去重与完整性校验 |
| `status` | `varchar(32)` | `uploading`、`active`、`deleted` |
| `uploaded_by` | `bigint` | 上传用户 |
| `uploaded_at` | `timestamptz` | 上传时间 |

#### 6.2.11 `uploadmeta`

| 字段 | 类型建议 | 说明 |
|---|---|---|
| `uploadmeta_id` | `bigint generated always as identity` | 主键 |
| `tenant_id` | `bigint` | 租户隔离必填字段 |
| `upload_id` | `bigint` | 关联 `uploads.id` |
| `meta_key` | `varchar(191)` | 元数据键 |
| `meta_value` | `jsonb` | 元数据值 |
| `created_at` / `updated_at` | `timestamptz` | 时间戳 |

约定：

- `(tenant_id, upload_id, meta_key)` 唯一。
- 常见键：`image.width`、`image.height`、`image.thumbnail`、`image.variants`、`video.duration`、`checksum`、`source.post_id`。
- 删除上传文件前必须检查 `postmeta` 中的引用，存在引用时禁止物理删除，只标记 `status = deleted`。

#### 6.2.12 治理扩展表

首期核心表为上述十一张。以下表用于治理与异步可靠性，不参与内容主模型：

| 表 | 职责 |
|---|---|
| `cms_audit_log` | 内容发布、用户变更、设置变更、插件启停、主题切换审计 |
| `cms_webhook_outbox` | 外部扩展事件投递、重试与失败记录 |

插件注册、主题注册、内容类型定义、区块定义、钩子订阅首期均存入 `options`，不单独建表。若后续出现高频查询或复杂关系，再新增独立表并通过迁移脚本升级。

### 6.3 内容状态机

```text
DRAFT → REVIEW → SCHEDULED → PUBLISHED → ARCHIVED
  ↓        ↓          ↓           ↓
  └──────────→ REJECTED ←──────────┘

PUBLISHED → UNPUBLISHED → DRAFT/REPUBLISH
```

WordPress 风格落地方式：

- 当前文档是 `posts` 中一条主记录。
- 每次编辑生成一条 `posts` 修订记录：`post_type = 'revision'`、`post_parent = 原文 id`、`post_status = 'inherit'`。
- 当前发布版本通过 `postmeta._published_revision_id` 指向某条 revision。
- 定时发布使用 `postmeta._scheduled_at`，到达时间后由 `jobs` 云函数切换 `post_status`。
- 回滚即把历史 revision 的内容复制回主记录，并新增一条回滚 revision。
- `4.24-内容运营模块详细设计.md` 中运营位状态机继续沿用，CMS 不覆盖其业务状态。

### 6.4 现有 DTO 到 posts/postmeta 映射

| 现有 DTO/数据 | `post_type` | 存储方式 |
|---|---|---|
| `SitePageDto` / `SiteSection` | `site_page` | `post_title` 存标题，`postmeta.cms.sections` 存区块数组，`post_content` 可存序列化正文 |
| `PricingPlanDto` | `pricing_plan` | `post_title` 存套餐名，`postmeta.cms.tier`、`cms.features`、`cms.entitlements` 存结构化字段 |
| `HelpArticleDto` | `help_article` | `post_content` 存 `bodyMd`；帮助分组写入 `terms` + `term_taxonomy.taxonomy = 'help_group'`，通过 `term_relationships` 关联 |
| 文章分类 | `article` | 分类写入 `terms` + `term_taxonomy.taxonomy = 'category'`，关联写入 `term_relationships` |
| 文章标签 | `article` | 标签写入 `terms` + `term_taxonomy.taxonomy = 'post_tag'`，关联写入 `term_relationships` |
| `ArticleDto` | `article` | `post_content` 存 `bodyMd`，`post_name` 存文章 id/slug，`postmeta.cms.cover`、`cms.summary`、`cms.ad_slots` 存扩展字段 |
| `TenantPageDto` | `tenant_page` | `postmeta.cms.tenant_code`、`cms.intro`、`cms.contact`、`cms.showcase` 存租户单页字段 |
| `AdSlotDto` | `ad_slot` | `postmeta.cms.position_code`、`cms.plan_tier`、`cms.content`、`cms.link` 存广告内容 |
| 菜单项 | `nav_menu_item` | `post_title` 存显示名，`menu_order` 排序，`post_parent` 表示层级，`postmeta.cms.menu_code`、`cms.target` 存归属与跳转 |
| 修订版本 | `revision` | `post_parent` 指向原文，`post_content`/`post_title` 存快照，`postmeta._source_post_id` 标识来源 |
| `website/src/content/*.ts` | 种子数据 | 迁移脚本转换为 `posts` + `postmeta` 记录，不再作为唯一数据源 |

---

## 7. 插件与主题扩展机制

### 7.1 扩展 Manifest

所有插件和主题统一使用 Manifest，建议字段：

| 字段 | 说明 |
|---|---|
| `id` | 全局唯一扩展 ID |
| `name` / `version` | 展示名与语义化版本 |
| `type` | `plugin` 或 `theme` |
| `minCoreVersion` / `maxCoreVersion` | CMS 核心版本兼容范围 |
| `permissions` | 所需权限范围，如 `content:read`、`media:write`、`hook:render` |
| `hooks` | 声明订阅的钩子与优先级 |
| `routes` | 管理端路由、公开路由注册声明 |
| `settingsSchema` | 配置 JSON Schema，后台表单据此生成 |
| `migrations` | 版本化迁移脚本标识 |
| `trustLevel` | `config`、`trusted`、`webhook` |

### 7.2 钩子体系

参考 WordPress 的 Action/Filter，但使用 TypeScript 契约强约束。

| 类别 | 示例钩子 | 用途 |
|---|---|---|
| 内容生命周期 | `cms.content.beforeCreate`、`cms.content.afterPublish` | 校验、审计、同步 |
| 字段与校验 | `cms.content.validate.<type>`、`cms.block.render.<blockType>` | 字段扩展、区块渲染 |
| 发布与缓存 | `cms.publish.before`、`cms.publish.after` | CDN 刷新、预渲染触发 |
| 媒体 | `cms.media.afterUpload`、`cms.media.beforeDelete` | 图片处理、引用检查 |
| 后台 UI | `cms.admin.menu.register`、`cms.admin.editor.toolbar` | 插件注册菜单、编辑器按钮 |
| 路由 | `cms.route.public.register`、`cms.route.admin.register` | 注册扩展页面 |
| 主题 | `cms.theme.settings`、`cms.theme.template.resolve` | 主题设置与模板选择 |

钩子执行约束：

- 固定顺序：按 `priority` 排序，同优先级按注册顺序。
- 必须有超时、错误隔离与审计；失败不得破坏核心事务。
- Filter 返回值必须通过 schema 校验。
- Action 失败进入审计与 outbox，不静默吞错。

### 7.3 插件安全分级

| 级别 | 执行方式 | 适用场景 | 安全策略 |
|---|---|---|---|
| L0 配置型 | 只读 Manifest + 设置 + 声明式钩子 | 表单扩展、菜单扩展、主题设置 | 无服务端任意代码 |
| L1 受信插件 | 平台审核后进入云函数白名单 | 内部业务扩展 | 版本锁定、权限范围、审计 |
| L2 Webhook 插件 | 出站 HTTPS 调用外部服务 | 第三方发布、外部审核 | URL 白名单、HMAC 验签、超时、重试上限 |
| L3 未受信代码 | 默认禁止 | 租户上传服务端代码 | 不支持；避免多租户任意代码执行 |

### 7.4 主题系统

采用 WordPress 风格模板层级，但限定为**构建期编译、租户选择**：

```text
themes/<theme-code>/
├─ theme.json
├─ templates/
│  ├─ article-[slug].tsx
│  ├─ article.tsx
│  ├─ page.tsx
│  └─ index.tsx
├─ blocks/
│  └─ hero.tsx
└─ styles/
```

规则：

- 模板解析优先级：`contentType-slug` → `contentType` → `page` → `index`。
- 区块通过 `cms_block_type` 注册，主题只能使用白名单区块。
- 租户不能上传任意主题代码；只能选择平台已发布主题并覆盖配置。
- 主题切换后触发预览、静态重建和 CDN 刷新。

---

## 8. 路由与管理后台结构

### 8.1 管理端路由

扩展现有 `ADMIN_ROUTES` 单表模式：

| 路径 | 菜单分组 | 权限 | 说明 |
|---|---|---|---|
| `/admin/cms/overview` | 内容 | `content:view` | 内容总览 |
| `/admin/cms/content-types` | 内容 | `content:manage` | 内容类型与字段 schema |
| `/admin/cms/documents/:type` | 内容 | `content:view` | 某类型内容列表 |
| `/admin/cms/documents/:type/:id` | 内容 | `content:update` | 内容编辑器 |
| `/admin/cms/revisions/:id` | 内容 | `content:view` | 版本对比与回滚 |
| `/admin/cms/media` | 内容 | `content:manage` | 媒体库 |
| `/admin/cms/menus` | 内容 | `content:manage` | 菜单管理 |
| `/admin/cms/taxonomies` | 内容 | `content:manage` | 分类法与术语 |
| `/admin/cms/themes` | 系统 | `system:manage` | 主题选择与配置 |
| `/admin/cms/plugins` | 系统 | `system:manage` | 插件安装、启用、配置 |
| `/admin/cms/settings` | 系统 | `system:manage` | 站点设置 |
| `/admin/cms/audit` | 系统 | `system:log` | 内容审计日志 |

插件可通过 `cms.admin.menu.register` 注册额外路由，但必须声明权限码并经过 Manifest 校验。

### 8.2 公开与预渲染路由

| 路径 | 数据来源 | 发布方式 |
|---|---|---|
| `/`、`/about`、`/help`、`/pricing`、`/contact` | `site_page` | 构建期预渲染 |
| `/s/:tenantCode` | `tenant_page` | 构建期预渲染 |
| `/s/:tenantCode/article/:id` | `article` | 构建期预渲染 |
| 新增插件公开页 | 插件注册路由 | 白名单 + 构建期收集 |

`PRERENDER_PATHS` 应从静态数组升级为构建期从 CMS 公开内容动态生成。发布后由 `cms.publish.after` 触发增量重建或 CDN 刷新。

### 8.3 API 端点命名

以现有规划的 `content` 云函数为 CMS 核心宿主：

| 端点 | 用途 |
|---|---|
| `admin.cms.contentType.list/create/update/delete` | 内容类型管理 |
| `admin.cms.document.list/detail/create/update/delete` | 内容文档 CRUD |
| `admin.cms.document.submit/publish/unpublish/rollback` | 审核与发布 |
| `admin.cms.media.uploadToken/list/bind/delete` | 媒体库 |
| `admin.cms.menu.*`、`admin.cms.taxonomy.*` | 菜单与分类 |
| `admin.cms.theme.list/activate/settings` | 主题 |
| `admin.cms.plugin.list/activate/deactivate/settings` | 插件 |
| `public.cms.page`、`public.cms.article`、`public.cms.menu` | 公开读取 |
| `internal.cms.publish`、`internal.cms.reindex` | 发布后任务 |

---

## 9. 权限体系与安全设计说明

### 9.1 角色与权限映射

沿用 `packages/shared-types/auth.ts` 的 6 角色字典，不新增自由角色。

| 角色 | CMS 权限建议 |
|---|---|
| `platform_admin` | 平台级内容类型、主题、插件、平台广告、跨租户审计 |
| `tenant_owner` | 租户内容 CRUD、发布、菜单、媒体、主题选择、插件启用 |
| `store_manager` | 查看内容、门店相关展示位效果；默认不开放发布 |
| `cashier` | 默认无 CMS 权限 |
| `finance` | 仅套餐/价格相关内容查看，不开放编辑发布 |
| `support` | 内容只读、帮助文章查看；不开放删除/发布 |

权限码优先使用现有 `content:*`、`system:*`；若新增 `cms` 模块位，必须统一写入共享契约，禁止页面内硬编码。

### 9.2 五层授权

| 层 | 控制 |
|---|---|
| 前端路由 | 仅隐藏入口，提升体验，不作为安全边界 |
| API Guard | 云函数入口校验登录态、角色、权限码 |
| Service 层 | 校验资源归属、状态机、字段级权限 |
| Repository 层 | 强制注入 `tenant_id`、`site_id`，禁止裸查询 |
| DB RLS | 最终强隔离；公开读仅允许已发布公开内容 |

### 9.3 安全设计说明

1. **机制**：防止跨租户内容越权、插件越权、公开接口泄露草稿、媒体滥用和发布流程被绕过。
2. **实现**：`ApiResult` 包络、zod 入参校验、DTO 白名单、AuthGuard、权限码、RLS、审计日志、请求限流、Webhook 白名单。
3. **配置阈值**：内容文档数、媒体上传大小、插件启用数、钩子超时、Webhook 重试次数均按套餐配额。
4. **合规引用**：含联系方式、顾客信息、操作日志的数据按 PIPL 最小必要原则处理；敏感信息单独同意；密钥仅服务端配置。
5. **潜在风险**：插件与主题是可执行扩展面，必须默认禁用任意租户代码；所有扩展来自平台审核白名单。
6. **强制要求**：CSP、HSTS、`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`；高成本发布、AI、媒体处理接口实施配额与费用预警。

---

## 10. 迁移与兼容策略

### 10.1 数据迁移

四步迁移：

1. **盘点**：把 `website/src/content/*.ts` 映射为 CMS 内容类型和种子数据。
2. **导入**：通过一次性脚本写入 PG，生成初始 revision 与 published 记录。
3. **双读校验**：构建期分别读取静态源和 CMS 源，比对 DTO 与页面输出。
4. **切换**：`content-source.ts` 切到 CMS；静态文件保留为 fixture，最终从数据源职责中移除。

约束：

- 迁移可重复执行，使用确定性 ID 与 checksum。
- 不删除旧静态文件，先降级为 fixture。
- 不改公开 URL；若必须改，配置重定向并记录。
- 迁移前备份，迁移后做 RLS 负向测试。

### 10.2 API 兼容

兼容期限定为两个迭代，不做无限兜底：

| 阶段 | 策略 |
|---|---|
| C0 | 冻结现有 `admin.content.*` 与静态 DTO，不新增旧协议端点 |
| C1/C2 | 新 CMS 端点上线；`content-source.ts` 内部适配新旧数据结构 |
| C3 | 后台与官网全部改走 `admin.cms.*` / `public.cms.*` |
| C4 | 删除旧端点别名和适配器，清理静态源依赖 |

### 10.3 Schema 与扩展兼容

- 每个内容类型带 `schema_version`。
- 字段新增允许默认值；字段删除必须走废弃标记 → 迁移 → 物理删除。
- 插件/主题声明 `minCoreVersion` / `maxCoreVersion`。
- CMS 核心破坏性变更至少提前两个小版本公告。
- 发布前执行兼容性检查：schema、hook 名、权限码、manifest。

### 10.4 文档兼容

同步修正：

- README 中 React Router v7 改为实际 8.5.3。
- Web SDK 描述改为实际使用 `cloudbaseone/sdk`。
- `FUNCTION_BY_DOMAIN` 在 `endpoints.ts` 与 `api.ts` 中重复声明，收敛为单一来源。
- CMS 目录、端点、权限码、表结构进入统一文档索引。

---

## 11. 分阶段实施路线图与里程碑

> 工期按单主线团队估算，可并行压缩，但不得跨越关键依赖。

| 阶段 | 目标 | 交付物 | 依赖 | 里程碑 |
|---|---|---|---|---|
| C0 契约冻结，1 周 | 明确 CMS 边界与契约 | CMS 契约文档、目录规划、Manifest v0、Hook 命名表、权限矩阵、数据模型评审稿 | 确认 PG 环境、确认扩展安全策略 | **CM0：方案冻结** |
| C1 内核底座，2–3 周 | 建立可运行 CMS 内核 | PG migrations：`posts`、`postmeta`、`terms`、`term_taxonomy`、`term_relationships`、`termmeta`、`users`、`usermeta`、`options`、`uploads`、`uploadmeta`；RLS 策略、`content` 云函数 CMS 路由、zod 校验、DTO 白名单、审计 | C0、`cloudbaseone` 接入、PG 可用 | **CM1：内核可用** |
| C2 管理闭环，2–3 周 | 内容可创建、审核、发布、官网读取 | 内容列表/编辑器、媒体库、菜单、分类、发布状态机、`content-source.ts` 适配、动态预渲染路径 | C1、云存储、CDN 刷新方案 | **CM2：CMS 最小闭环** |
| C3 扩展机制，2–3 周 | 插件与主题可用 | Hook 总线、插件 Manifest/生命周期、主题 Manifest/模板层级、区块注册表、示例插件、示例主题 | C1/C2 | **CM3：扩展可用** |
| C4 平台治理，2 周 | 扩展安全与运营治理 | 插件/主题白名单、版本兼容检查、扩展权限、Webhook outbox、审计日志查询、配额与限流 | C3 | **CM4：平台化可用** |
| C5 业务迁移，2–4 周 | 官网内容全面 CMS 化 | 文章、帮助、套餐、租户页、广告位、运营位迁移；静态源下线；迁移验收报告 | C2/C4 | **CM5：内容迁移完成** |
| C6 GA 强化，1–2 周 | 达到上线标准 | CI 门禁、契约测试、权限负向测试、性能报告、Runbook、安全自检表、运维看板 | C5 | **CM6：CMS GA** |

### 11.1 依赖关系

```text
C0 契约冻结
  ↓
C1 内核底座 ──→ C2 管理闭环 ──→ C5 业务迁移 ──→ C6 GA
  ↓                 ↓
  └──→ C3 扩展机制 ──→ C4 平台治理 ──┘
```

关键判断：

- **C1 未完成前不做管理端 UI**：避免前端围绕不稳定数据模型返工。
- **C2 未完成前不做插件市场**：没有稳定钩子和内容 API，插件契约会频繁变化。
- **C5 必须在 C4 后完成**：否则静态内容迁移后仍需二次改造。

---

## 12. 风险与验收标准

### 12.1 风险清单

| 风险 | 影响 | 缓解措施 | 早期信号 |
|---|---|---|---|
| 过度复刻 WordPress | 核心过重、延期 | 先做内容模型和最小后台，不做页面装修器与完整市场 | 需求不断扩展到营销/装修 |
| 多租户任意插件代码 | 越权、数据泄露 | 默认禁止租户上传服务端代码；白名单 + 权限范围 + 审计 | 出现“租户自定义云函数”诉求 |
| 动态 JSONB 查询性能差 | 列表慢、成本高 | 生成列、GIN 索引、字段白名单、分页上限 | P95 持续升高 |
| 静态站点与 CMS 实时性冲突 | 发布后页面不更新 | 发布钩子触发增量重建/CDN 刷新 | 运营反馈“已发布但看不到” |
| 权限绕过 | 跨租户泄露 | API Guard + RLS 双层负向测试 | 负向测试失败 |
| 契约漂移 | 前后端联调成本高 | 契约生成、zod 校验、CI 检查 | 手工改端点字符串 |
| 许可证风险 | 商用受限 | 只参考结构，不复制代码；许可证台账 | 引入第三方源码 |
| 迁移数据丢失 | 线上内容损坏 | 备份、checksum、幂等脚本、双读校验 | 迁移校验不一致 |
| 文档口径不一致 | 实施误判 | 每次阶段验收同步更新文档 | README 与依赖再次冲突 |

### 12.2 验收标准

#### 功能验收

- 可在不修改 API 代码的情况下，通过 schema 新增一个内容类型并完成 CRUD。
- 文章与页面支持草稿、审核、发布、下线、回滚。
- 媒体上传后生成媒体资产记录，并能被内容引用。
- 菜单、分类、租户页、广告位由 CMS 管理。
- 官网预渲染内容来自 CMS，静态源不再是唯一数据源。
- 主题切换后公开页渲染变化，内容数据不变。
- 示例插件可注册后台菜单、内容生命周期钩子与公开路由。
- 插件停用后钩子不再执行。

#### 安全验收

- 所有 CMS 端点均有 AuthGuard 与权限码校验。
- 跨租户访问全部被 RLS 与服务端拒绝。
- 公开接口只返回已发布、公开范围内容。
- 前端产物无 API Key、数据库凭证、Master Key。
- 所有入参经 zod 校验，所有出参经 DTO 白名单。
- 审计日志记录内容发布、插件启停、主题切换、删除操作。
- 安全响应头、限流、配额、Webhook 白名单生效。

#### 质量验收

- CMS 核心模块单测覆盖率 ≥ 80%。
- 权限与 RLS 负向用例通过率 100%。
- 契约测试覆盖所有 `admin.cms.*` / `public.cms.*` 端点。
- 迁移脚本重复执行结果一致，checksum 无差异。
- 内容列表、详情、发布接口 P95 ≤ 500ms，媒体与发布任务按异步处理。
- CI 执行 `pnpm format:check`、`pnpm exec eslint`、`pnpm exec vitest run`、`cbf check`。

#### 交付验收

- 每个阶段必须提交：变更说明、接口文档、迁移脚本、测试用例、验收记录。
- C6 必须提交：CMS 使用手册、插件开发指南、主题开发指南、迁移回滚 Runbook、安全自检表。

---

## 13. 开放问题与决策项

| 问题 | 建议 | 影响 |
|---|---|---|
| 是否允许租户自定义服务端插件代码 | 不建议；仅平台审核插件 + 配置型扩展 | 决定扩展安全模型 |
| CMS 核心宿主采用 `content` 函数还是独立 `cms` 函数 | 建议先复用规划的 `content` 函数，内部模块化；规模后再拆 | 避免与现有 16 函数规划冲突 |
| 是否首期支持多语言 | 建议首期不支持，但数据模型预留 `locale` 字段 | 避免过早复杂化 |
| 是否支持多站点 | 数据模型预留 `site_id`，首期只启用一个站点 | 影响租户单页与官网扩展 |
| 内容审核是否作为发布门禁 | 文章/页面建议启用，运营位沿用现有状态机 | 影响后台流程 |
| 发布实时性 SLA | 建议公开页 5–10 分钟内可见，强实时页面走公开 API | 影响预渲染与 CDN 策略 |
| 静态内容是否彻底删除 | 建议 C5 后降级为 fixture，C6 后移除数据源职责 | 影响兼容策略 |
| 外部 CMS 开源代码是否引入 | 不引入；仅参考结构 | 许可证与维护风险控制 |

---

## 14. 版本记录

| 版本 | 日期 | 变更摘要 |
|---|---|---|
| 0.1 | 2026-12-09 | 初稿。基于现有代码、文档与 GitHub 开源 CMS 对照，形成 CMS 核心框架建设方案；补充目录详细规划、阶段化目录落点、依赖关系、风险与验收标准。 |
| 0.2 | 2026-12-09 | 按 WordPress 数据库结构范式调整核心模型：引入 `posts`、`postmeta`、`users`、`usermeta`、`options`、`uploads`、`uploadmeta` 七张核心表；修订、菜单、设置、内容类型与扩展注册映射到核心表；同步迁移目录、阶段交付物和模块职责。 |
| 0.3 | 2026-12-09 | 补充 WordPress 风格内容分类体系：新增 `terms`、`term_taxonomy`、`term_relationships`、`termmeta` 四张核心表；分类、标签、帮助分组与菜单分组统一由分类关系表承载；同步迁移目录、索引、RLS、DTO 映射、阶段交付物与模块职责。 |
| 0.4 | 2026-12-09 | 新增 `cms-presets/` 预设内容目录规划，采用 `base/` 只读基准预设与 `overlays/` 二次开发覆盖包双层结构；补充 profiles、schemas、generated、覆盖规则、数据库映射、脚本命令与 `.gitignore` 建议。 |
| 0.5 | 2026-12-09 | 替换 0.4 的源码内预设方案，采用 WordPress Pattern / Statamic Starter Kit / Strapi Template / Payload Seed / Directus Snapshot 的综合范式，改为“框架源码 / 内容套件 / 项目内容”三层分离；框架源码不再存放业务预设内容。 |
