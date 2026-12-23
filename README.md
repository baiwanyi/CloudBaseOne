# CloudBase One

> 基于 React 与 CloudBase 云函数的统一项目底座。用一套工程结构、契约体系、权限模型、内容能力、管理端基础与扩展机制，支撑多个业务项目快速启动与长期演进。

**版本**：0.1  
**日期**：2026-12-09  
**状态**：方案稿／待评审  

---

## 目录

1. 项目定位
2. 命名决策
3. 设计原则
4. 总体架构
5. 包与目录规划
6. 内容能力与 CMS 模块
7. 数据库设计约定
8. 内容套件与项目内容目录
9. 权限与安全边界
10. 分阶段实施路线图
11. 命名与工程规范
12. 非目标
13. 开放问题

---

## 1. 项目定位

`CloudBase One` 不是一个 CMS 产品，也不是单纯的 React Admin 模板，而是一个面向多项目复用的统一应用底座。

它的技术基线是：

- 前端：React + TypeScript + Vite + Tailwind CSS
- 后端：CloudBase 云函数
- 数据库：CloudBase PostgreSQL
- 认证：CloudBase Auth
- 文件：CloudBase 云存储
- 包管理：pnpm workspace
- 部署：CloudBase CLI / CloudBase 静态托管 / CDN

它提供以下通用能力：

| 能力 | 说明 |
|---|---|
| 工程骨架 | 多端应用、共享包、云函数、数据库迁移、测试与部署目录 |
| 契约体系 | API 包络、错误码、分页、权限码、SessionContext、DTO |
| 访问层 | 统一云函数调用、requestId、错误归一、DTO 白名单 |
| 权限体系 | 角色、权限码、租户上下文、服务端守卫、RLS |
| 内容能力 | 文章、页面、分类、媒体、菜单、设置、修订与发布 |
| 管理端基础 | 路由元数据、布局、权限守卫、表格、表单、编辑器外壳 |
| 扩展机制 | 插件、主题、钩子、内容套件、站点配方 |
| 发布能力 | 静态内容读取、预渲染路径、CDN 刷新 |
| 项目模板 | 快速创建新项目、选择内容套件、继承统一规范 |

一句话定位：

> **CloudBase One 是 CloudBase One 体系中基于 React 与 CloudBase 的统一项目底座；CMS 只是它上面的一个模块。**

---

## 2. 命名决策

### 2.1 最终名称

| 对象 | 名称 |
|---|---|
| 框架名 | `CloudBase One` |
| 中文说明名 | CloudBase One 应用底座 |
| GitHub 仓库名 | `cloudbaseone` |
| GitHub 展示名 | `CloudBase One` |
| npm 作用域 | `@cloudbaseone` |
| CLI 命令 | `cloudbaseone` |
| 副标题 | Powered by CloudBase Cloud Functions |

### 2.2 为什么叫 CloudBase One

| 名称元素 | 含义 |
|---|---|
| `CloudBase One` | 延续品牌体系 |
| `React` | 明确主要前端技术栈 |
| `One` | 表示统一底座、一套规范、多项目复用 |
| `CloudBase` | 作为后端实现事实，不进入主名称，写入描述和适配包 |

`One` 的语义定义：

> One foundation, many projects.  
> 一套底座，多个项目。

### 2.3 不采用的名称

| 名称 | 原因 |
|---|---|
| `CloudBase One CMS One` | 会把框架限制在 CMS 场景 |
| `CloudBase One React CMS One` | 同上，CMS 不应成为底座主名 |
| `CloudBase One CloudBase One` | 只强调后端，忽略 React，且与 `cloudbaseone` 容易混淆 |
| `CloudBase One for CloudBase` | 可作为展示副标题，不建议作为仓库名 |
| `CloudBaseOne-for-CloudBase` | 大小写混用、`CloudBaseOne` 连写、`for` 口语化，不利于命令行和 URL |
| `CloudBase One One` | 过于宽泛，技术边界不清 |

### 2.4 GitHub 仓库别名

推荐：

```text
GitHub repository: cloudbaseone
Display name: CloudBase One
Description: A React-based application foundation powered by CloudBase cloud functions.
```

如果强调 CloudBase 专用版本，可采用：

```text
GitHub repository: cloudbaseone-cloudbase
Display name: CloudBase One for CloudBase
```

但主仓库建议仍使用 `cloudbaseone`，CloudBase 作为默认适配器和部署事实存在。

---

## 3. 设计原则

| 原则 | 落地方式 |
|---|---|
| 底座优先 | 先做通用能力，再做具体业务模块 |
| 契约先行 | API、DTO、权限码、扩展 Manifest、Hook 先定义再实现 |
| React 为主 | 管理端、主题渲染、内容编辑优先使用 React |
| CloudBase 为后端基线 | 云函数统一承载业务 API，PG + RLS 保证一致性 |
| 模块化 | 内容、CMS、订单、会员、营销等能力都作为模块接入 |
| 二次开发隔离 | 框架源码、内容套件、项目私有内容三层分离 |
| 安全默认 | AuthGuard、DTO 白名单、RLS、审计、限流、密钥服务端化 |
| 可验证 | 契约测试、权限负向测试、迁移校验、构建门禁 |

---

## 4. 总体架构

```text
┌──────────────────────────────────────────────┐
│ React 应用层                                 │
│ 管理后台 / 官网 / 租户单页 / 数据看板 / 主题渲染 │
└──────────────────────┬───────────────────────┘
                       │
┌──────────────────────▼───────────────────────┐
│ CloudBase One 前端基础                    │
│ Router / Layout / Auth Gate / Form / Table   │
│ CMS SDK / Content SDK / Theme Runtime        │
└──────────────────────┬───────────────────────┘
                       │ 统一 API 包络 + requestId
┌──────────────────────▼───────────────────────┐
│ CloudBase 云函数层                           │
│ auth / content / cms / service / jobs / ...  │
└──────────────────────┬───────────────────────┘
                       │
┌──────────────────────▼───────────────────────┐
│ 数据层                                       │
│ PostgreSQL + RLS / 云存储 / 云数据库缓存       │
└──────────────────────────────────────────────┘
```

核心链路：

```text
React 页面 → CMS/Content SDK → 云函数端点 → AuthGuard → Service → Repository → PostgreSQL/RLS
```

---

## 5. 包与目录规划

### 5.1 推荐包命名

| 包 | 名称 | 职责 |
|---|---|---|
| 核心包 | `@cloudbaseone/core` | 通用运行时、启动器、核心工具 |
| 契约包 | `@cloudbaseone/contracts` | API、DTO、权限码、Hook、Manifest 类型 |
| CloudBase 适配器 | `@cloudbaseone/cloudbase` | SDK 初始化、云函数调用、RLS 上下文约定 |
| 管理端包 | `@cloudbaseone/admin` | 后台布局、路由、权限守卫、通用组件 |
| 认证包 | `@cloudbaseone/auth` | 会话、权限判断、角色映射 |
| 内容包 | `@cloudbaseone/content` | 内容读取、发布、渲染基础能力 |
| CMS 模块 | `@cloudbaseone/cms` | 内容类型、文章、页面、媒体、菜单管理等 |
| CLI | `@cloudbaseone/cli` | 初始化、快照、配方、内容套件命令 |

### 5.2 仓库目录

```text
cloudbaseone/
├─ apps/
│  ├─ admin/                         # 管理后台应用
│  ├─ website/                       # 官网与内容展示应用
│  └─ display/                       # 展示屏等端应用
├─ packages/
│  ├─ core/
│  ├─ contracts/
│  ├─ cloudbase/
│  ├─ admin/
│  ├─ auth/
│  ├─ content/
│  ├─ cms/
│  └─ cli/
├─ cloudfunctions/
│  ├─ auth/
│  ├─ content/
│  ├─ cms/
│  ├─ service/
│  ├─ jobs/
│  └─ config/
├─ packages/database/
│  ├─ migrations/
│  ├─ rls/
│  ├─ seeds/
│  └─ checks/
├─ templates/
│  ├─ blank/
│  ├─ admin/
│  └─ website/
│  ├─ scripts/
├─ docs/
└─ README.md
```

### 5.3 内容套件独立仓库

```text
cloudbaseone-content-kits/
├─ kits/
│  ├─ core/
│  └─ retail-starter/
└─ scripts/
```

---

## 6. 内容能力与 CMS 模块

`CloudBase One` 原生包含内容能力，但不把框架定义为 CMS。

### 6.1 内容能力

内容能力是底座的一部分，提供：

- 内容类型
- 文档模型
- 分类与术语
- 媒体资产
- 菜单
- 设置
- 修订与发布
- 公开内容读取
- 静态预渲染适配

对应包：

```text
@cloudbaseone/content
```

### 6.2 CMS 模块

CMS 是内容能力上的一个业务模块，提供：

- 内容类型管理
- 文章/页面编辑器
- 媒体库
- 菜单管理
- 分类管理
- 主题与插件配置
- 发布审核与回滚
- 后台管理界面

对应包：

```text
@cloudbaseone/cms
```

### 6.3 关系

```text
@cloudbaseone/core
        ↓
@cloudbaseone/content
        ↓
@cloudbaseone/cms
        ↓
具体业务项目
```

---

## 7. 数据库设计约定

数据库采用 WordPress 风格的“主表 + 元数据表 + 分类关系表”，并适配多租户与 CloudBase PostgreSQL。

数据库 schema 名称：

```text
cms
```

核心表：

| 表 | 用途 |
|---|---|
| `posts` | 文章、页面、菜单项、修订等统一内容主体 |
| `postmeta` | 内容扩展字段 |
| `terms` | 分类、标签、分组等术语本体 |
| `term_taxonomy` | 分类法、层级、描述与计数 |
| `term_relationships` | 内容与术语关系 |
| `termmeta` | 分类术语扩展字段 |
| `users` | 后台用户与 CloudBase Auth uid 映射 |
| `usermeta` | 用户扩展属性 |
| `options` | 站点设置、主题设置、插件设置、内容类型定义 |
| `uploads` | 上传文件主表 |
| `uploadmeta` | 上传文件元数据 |

治理表：

| 表 | 用途 |
|---|---|
| `cms_audit_log` | 审计日志 |
| `cms_webhook_outbox` | 外部 webhook 事件投递 |

关键约束：

- 所有核心表带 `tenant_id`
- 内容公开读只允许 `published + public`
- 修改使用参数化 SQL
- RLS 做最终隔离
- 后台编辑内容默认标记为非托管，内容套件重跑不得覆盖

---

## 8. 内容套件与项目内容目录

### 8.1 三层分离

```text
1. 框架源码仓库
   cloudbaseone/
   只放框架、模块、契约、迁移、测试、文档。

2. 内容套件仓库 / 包
   cloudbaseone-content-kits/
   放可复用的结构配置、示例内容、媒体资产。

3. 二次开发项目
   merchant-project/
   选择内容套件，并在 cms-content/ 中维护私有内容。
```

### 8.2 内容套件目录

```text
cloudbaseone-content-kits/
├─ kits/
│  ├─ core/
│  │  ├─ kit.json
│  │  ├─ schema/
│  │  ├─ content/
│  │  ├─ terms/
│  │  ├─ menus/
│  │  ├─ media/
│  │  ├─ assets/
│  │  └─ snapshots/
│  └─ retail-starter/
└─ scripts/
```

### 8.3 二次开发项目目录

```text
merchant-project/
├─ cloudbaseone.config.ts
├─ cms-content/
│  ├─ recipe.json
│  ├─ schema/
│  ├─ content/
│  ├─ terms/
│  ├─ menus/
│  ├─ media/
│  └─ assets/
├─ cms-generated/
└─ package.json
```

### 8.4 覆盖优先级

```text
content kit schema
< content kit content
< project recipe
< cms-content/overrides.json
< 本地环境变量
```

规则：

- 稳定键使用 `kind + code/slug`
- 结构配置使用 `upsert`
- 初始内容默认 `createOnly`
- 媒体资产按 checksum 去重
- 后台手工编辑内容默认不覆盖
- 所有导入写入审计日志

---

## 9. 权限与安全边界

| 层级 | 机制 |
|---|---|
| 前端 | 路由守卫、菜单过滤、权限码体验控制 |
| API | AuthGuard、权限码、租户上下文 |
| Service | 资源归属、状态机、字段级权限 |
| Repository | 强制注入 `tenant_id` / `site_id` |
| 数据库 | RLS 行级隔离 |
| 输出 | DTO 白名单 |
| 审计 | 发布、删除、插件启停、主题切换写入日志 |

安全要求：

- 不向前端暴露 API Key、数据库凭证、Master Key
- 插件默认不允许执行租户任意服务端代码
- 第三方 Webhook 使用 URL 白名单、HMAC、超时与重试上限
- 必须实现 CSP、HSTS、X-Content-Type-Options、X-Frame-Options、Referrer-Policy
- 高成本接口必须有限流、配额与费用预警

---

## 10. 分阶段实施路线图

| 阶段 | 目标 | 关键交付物 |
|---|---|---|
| C0 | 命名与契约冻结 | 本 README、契约包、命名规范、目录规划 |
| C1 | 底座可用 | 工程骨架、CloudBase 适配器、统一 API 包络、AuthGuard |
| C2 | 内容能力可用 | `posts/postmeta`、分类表、媒体、发布、公开读取 |
| C3 | 管理端闭环 | 路由、布局、内容列表、编辑器、媒体库、菜单 |
| C4 | 扩展机制 | Hook、插件、主题、内容套件、站点配方 |
| C5 | 业务项目接入 | 商户后台、官网、租户页等迁移到底座 |
| C6 | GA | 测试门禁、Runbook、安全自检、性能验收 |

---

## 11. 命名与工程规范

### 11.1 包命名

```text
@cloudbaseone/<module>
```

示例：

```text
@cloudbaseone/core
@cloudbaseone/admin
@cloudbaseone/cms
```

### 11.2 内容套件命名

```text
@cloudbaseone/kit-<name>
```

示例：

```text
@cloudbaseone/kit-core
@cloudbaseone/kit-retail-starter
```

### 11.3 端点命名

```text
admin.<domain>.<action>
public.<domain>.<action>
internal.<domain>.<action>
```

示例：

```text
admin.cms.document.create
public.content.page
internal.cms.reindex
```

### 11.4 CLI 命令

```text
cloudbaseone init
cloudbaseone kit:validate
cloudbaseone recipe:plan
cloudbaseone recipe:apply
cloudbaseone snapshot:export
cloudbaseone snapshot:apply
```

---

## 12. 非目标

| 非目标 | 原因 |
|---|---|
| 不做 CMS 专用品牌 | 框架服务于多种项目，CMS 只是模块 |
| 不做 Vue/Angular 版本 | 当前基线明确基于 React |
| 不做任意后端适配 | 当前后端统一为 CloudBase 云函数 |
| 不做租户任意服务端代码执行 | 多租户 SaaS 下任意代码执行风险过高 |
| 不把业务预设内容放进框架源码 | 通过内容套件与项目内容目录隔离 |

---

## 13. 开放问题

| 问题 | 建议 |
|---|---|
| 框架是否长期保持 CloudBase 专用 | 短期是；长期通过 `@cloudbaseone/cloudbase` 适配器隔离 |
| `One` 是否代表产品代际 | 建议定义为“统一底座”而非版本号 |
| CMS 模块是否单独发版 | 建议独立包 `@cloudbaseone/cms` |
| 内容套件是否公开 | 通用套件可公开，客户私有内容放项目仓库 |
| CLI 是否保留短别名 | 可保留 `cloudbaseone`，不建议再增加过多别名 |

---

## 14. 当前落地状态

框架底座已落地于 `apps/`，包含应用入口、注册契约、CloudBase 适配、通用 hooks/services/types/utils 与中英文词条。认证（`cloudfunctions/auth/`）、系统配置（`cloudfunctions/options/`）与内容能力（`cloudfunctions/content/`）三个云函数已接入，内容域表结构与行级隔离见 `packages/database/migrations/0004-0006`。上文目录与包规划仍为总体目标，当前实现以《框架底座说明》为准。文档索引见 [docs/index.md](./docs/index.md)。

脚本命令（`cloudbase:init`、`db:create`、`db:sync`、`cloudbase:build/verify/deploy`）的操作与说明见 [apps/scripts/README.md](./apps/scripts/README.md)。
