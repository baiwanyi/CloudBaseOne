# CloudbaseOne

| 元数据 | 值 |
| --- | --- |
| 状态 | 已维护 |
| 版本 | 0.1 |
| 日期 | 2026-12-24 |
| 适用范围 | `cloudbaseone` 仓库（前端 SPA、5 个云函数、共享包与脚本） |
| 事实来源 | 以代码实际实现为准；文档与代码冲突时同步修订文档 |

基于 React 与 CloudBase 云函数的统一应用底座，提供认证、权限、内容、系统配置、日志审计与扩展注册能力。

---

## 目录

- [1. 技术栈与工作区](#1-技术栈与工作区)
- [2. 快速开始](#2-快速开始)
- [3. 仓库结构](#3-仓库结构)
- [4. 前端架构](#4-前端架构)
- [5. 云函数与数据层](#5-云函数与数据层)
- [6. 安全边界](#6-安全边界)
- [7. 扩展机制](#7-扩展机制)
- [8. 测试与质量门禁](#8-测试与质量门禁)
- [9. 文档索引](#9-文档索引)

---

## 1. 技术栈与工作区

| 层 | 选型 |
| --- | --- |
| 前端 | React 19.3.1、Vite 8.4.5、React Router 8.5.5、TanStack Query 5.108.9、Tailwind CSS 4.3.5、shadcn/ui（`@base-ui/react`） |
| 认证与 SDK | `@cloudbase/js-sdk` 4.1.0-beta.5 + `cloudsdkone` 适配层 |
| HTTP | `@packages/http` 基于原生 `fetch` 的 `HttpClient`（非 axios） |
| 后端 | 5 个 CloudBase Web/事件云函数，基于 `cloudfunctionone/runtime/core` 的 `defineFunction` |
| 数据 | CloudBase 文档库 + PostgreSQL RPC/RLS（`PG_SCHEMA` 控制基座 schema，默认 `cbos`；业务模块 schema 在 `modules/<group>/module.ts` 中声明，留空回退 `PG_SCHEMA`；`packages/database/schema/` 全新建库、`packages/database/migrations/` 增量更新） |
| 语言与工具 | TypeScript 6（strict）、ESLint 10、Prettier 3、Vitest 5、pnpm workspace |

`pnpm-workspace.yaml` 声明 `.`、`apps`、`apps/*`、`packages/*`、`cloudfunctions/*`，并引入同级 workspace 包 `../cloudfunctionone` 与 `../cloudsdkone`；框架源码以 `cloudfunctionone/*`、`cloudsdkone` 导入。

---

## 2. 快速开始

所有脚本通过 `pnpm` 执行（`package.json:10-25`）：

```bash
pnpm install
pnpm run cloudbase:init      # 补齐 .env / .env.local、生成随机密钥、校验必填项、部署后播种默认配置
pnpm run dev                 # 启动前端开发服务器
```

| 命令 | 作用 |
| --- | --- |
| `pnpm run dev` / `build` / `preview` | Vite 开发、生产构建与预览；生产构建注入 CSP meta |
| `pnpm run cloudbase:build` / `cloudbase:verify` / `cloudbase:deploy` | 云函数构建、产物自检、构建并部署 |
| `pnpm run lint` / `typecheck` / `test` | ESLint、类型检查、Vitest |
| `pnpm run format` / `format:check` | Prettier 格式化与检查 |

`.env`、`.env.local` 已被 `.gitignore` 忽略，模板见 `.env.example`；密钥仅在服务端注入，命令日志只输出键名不回显值。详见 [`scripts/README.md`](./scripts/README.md)。

---

## 3. 仓库结构

```text
cloudbaseone/                     # 基座仓：仅保留基座开发内容
├── apps/
│   ├── index.html、index.ts、vite.config.ts、package.json
│   └── src/                      # main.tsx、pages、hooks、services、cloudbase、layouts、blocks、register、types、utils
├── cloudfunctions/               # 基座云函数：auth / content / options / system / auditor
├── scripts/                      # cloudbase-init.ts、pg-schema.ts 与项目根解析
├── public/                       # locales、favicon、站点模板 zip 等静态资源
├── packages/                     # 共享包与基座公共层（components、blocks、shadcn、contracts、http、fn、database、register 等）
├── templates/                    # 站点模板源文件
├── docs/                         # 基座开发、安全、日志、配置等规范
├── __tests__/                    # 基座测试
├── .cloudbaseone/                # 基座同步清单 base.json 与业务项目种子模板 seed/
├── cloudbaseone.config.ts        # 默认站点配置模板（groups: []）
└── cloudrun / modules            # 业务扩展目录不在基座仓保留
```

### 3.1 基座与业务项目分离

- 基座仓不承载业务内容；业务云函数、`cloudruns/`、`modules/`、`miniprogram/` 放在业务项目根目录。
- 业务项目通过 `cloudbaseone-cli` 初始化：基座六个目录（`apps/`、`cloudfunctions/`、`scripts/`、`public/`、`packages/`、`templates/`）以及 `tsconfig.base.json` 同步到业务项目 `cloudbaseone/` 下；种子配置写入业务项目根。
- 业务项目依赖关系：根配置 `tsconfig.base.json`、`eslint.config.mjs`、`vitest.config.ts`、`package.json` 指向 `cloudbaseone/` 内的基座源码；`cbf` 同时扫描 `cloudbaseone/cloudfunctions/`（基座函数）与根 `cloudfunctions/`（业务函数），由 `cloudfunctionone` 的 `scripts/build/lib/function-roots.mjs` 统一解析。
- 基座同步与业务边界、冲突判定、备份说明见 `cloudbaseone-cil` 的 README；业务项目通过根脚本 `base:sync` / `base:status` 调用。
- 每个大模块统一一个 `modules/<group>/module.ts`，经 `defineGroupModule` 聚合声明小模块的菜单分组、补充路由、小部件与 options，小模块目录不再单独提供 `module.ts`；页面仍由 `@modules/*/*/pages/**` 约定式扫描。

路径别名（`tsconfig.base.json`、`apps/vite.config.ts`）：`@apps/* → ./apps/src/*`、`@components/* → ./packages/shadcn/*`、`@modules/* → ./modules/*`（业务项目指向业务根 `modules/`）、`@packages/* → ./packages/*`、`@project-config → <项目根>/cloudbaseone.config.ts`。

---

## 4. 前端架构

### 4.1 启动链路

`apps/src/main.tsx` 注册 401 恢复策略（`sessionCheck()` 探测 `/auth/currentUser`，仅明确未认证时清理本地会话），读取 `readCloudBaseConfig()` 与 `buildAggregatedRegister(cloudbaseOneConfig.enabledModules, cloudbaseOneConfig.groups)`，挂载 `CloudBaseAppProvider`、`OAuthSessionBridge`、`AppToaster`、`ThemeProvider`、`LanguageProvider`、`QueryClientProvider`、`BuildAppRegister` 与 `RouterProvider`。

### 4.2 路由与页面

内置路由静态登记在 `apps/src/register/router.ts:20-110` 的 `BUILTIN_ROUTES`：

| 路径 | 权限码 | 页面 |
| --- | --- | --- |
| `/` | — | `Dashboard` |
| `/posts` | `content:read` | `ContentPage`（文章） |
| `/pages` | `content:read` | `ContentPage`（页面） |
| `/sites` | `site:read` | `SiteListPage` |
| `/post/:publicId` | `content:read` | `PostEditorPage` |
| `/categories` | `content:read` | `TermsPage`（分类） |
| `/tags` | `content:read` | `TermsPage`（标签） |
| `/type/:postType` | `content:read` | `ContentPage`（自定义内容） |
| `/sites/:id` | `site:read` | `SiteDetailPage` |
| `/options` | `config:manage` | `OptionsPage` |
| `/logs` | `system:log` | `LoggingPage` |
| `/snapshots` | `snapshot:manage` | `SnapshotsPage` |
| `/users` | `system:user` | `UsersPage` |
| `/roles` | `system:role` | `RolesPage` |
| `/uploads` | `file:manage` | `FilesPage` |

`/auth/login`、`/auth/register`、`/403` 与 `*` 在 `buildAppRouter` 中单独挂载；主布局挂 `authLoader`，带 `permission` 的路由挂 `permissionLoader`。侧边栏菜单来自数据库 `usePublicMenus()`（`apps/src/layouts/AppSidebar.tsx:92`）。页面入口 `index.tsx` 默认导出以适配 `lazy()`，业务 hooks 位于 `hook/`（单数）目录。页面路由与云函数网关端点（`/content/*` 等）相互独立，菜单路径存于 `packages/database/seeds/0002_menu_seed.sql`。

### 4.3 组件与样式

组件分三层：`@components/ui/*`（shadcn 原语）→ `@packages/components/*`（业务封装）→ `@apps/layouts/AppPage`（组合式插槽家族）。列表统一复用 `@packages/components/DataTable`（列配置、加载/错误/空态、分页与虚拟滚动），分页复用 `@packages/blocks/Pagination`，表单使用 `useState` 受控字段 + 原生 `<form>`；样式为 Tailwind CSS 4 + `oklch()` 色彩变量（`apps/src/globals.css`）。

### 4.4 数据层

```text
页面 hook/ → apps/src/services/* → requestWithTenant → @packages/http HttpClient
    → cloudfunctions/* defineFunction → V4 包络 {requestId, code, message, result}
    → unwrapFunctionResponse → invalidateQueries
```

页面 Hook 以 `useQuery` 读取 + `runMutation` 写入为主，全局 `QueryClient` 配置 `retry: 1`、`refetchOnWindowFocus: false`、`staleTime: 30_000`。前端 SDK 仅用于认证与媒体上传，业务读写全部走云函数 HTTP 端点。

---

## 5. 云函数与数据层

| 函数 | 触发器 | 职责 |
| --- | --- | --- |
| `auth` | HTTP `/auth` | 当前用户探测、登录上报与租户员工/角色/登录日志管理（Bearer 身份 + 租户 RPC） |
| `content` | HTTP `/content` | 内容、媒体、菜单的读写与公开查询 |
| `options` | HTTP `/options` | 系统配置、密钥加密、审计与内部接口 |
| `system` | HTTP `/system` | 操作日志、登录日志查询与 CSV 导出 |
| `auditor` | 事件 | 扫描失败审计队列并输出告警摘要 |

响应统一采用 V4 四字段包络 `{ requestId, code, message, result }`，成功带 `result`，失败仅含 `code`、`message`、`requestId`；未知异常返回固定文案不回显堆栈。

数据访问分两层：CloudBase 文档库用于系统日志（`cb_access_logs` 等）；PostgreSQL 承载系统配置（`system_config`/`system_config_history`）、租户/身份（`tenant`/`tenant_user`/`login_log`）与业务数据，通过 `RdbService.rpc(fn, args)` 传命名参数访问，`packages/database/schema/` 定义全新建库的基座 schema（默认 `cbos`，由 `PG_SCHEMA` 自定义；业务模块 schema 在 `modules/<group>/module.ts` 中声明，留空回退 `PG_SCHEMA`）、RPC 函数与 RLS 策略，`packages/database/migrations/` 存放增量更新，`packages/database/seeds/` 存放种子。`cloudbase:init` 在云函数部署后经内部端点幂等播种站点基础项与 WordPress 常用默认参数，已存在键不覆盖。审计日志经 `packages/fn/logging.ts` 递归脱敏后以 info 级单行 JSON 摘要输出。

---

## 6. 安全边界

| 层级 | 机制 |
| --- | --- |
| 浏览器 ↔ 网关 | 生产构建 CSP meta、CloudBase Auth Bearer、精确来源白名单 |
| 网关 ↔ 云函数 | `DEFAULT_SECURITY_HEADERS`、CIDR 白名单、令牌桶与 CAS 滑动窗口、IP/账号封禁 |
| 云函数 ↔ 数据 | `HttpGuard` 守卫链、10 个权限码/3 角色、身份推导 `tenantId`、RPC 命名参数、RLS |
| 密钥与日志 | 服务端 fail-fast、AES-256-GCM 配置加密、日志递归脱敏、错误响应不回显堆栈 |

完整认证流程、阈值、配置与未实现项见 [`docs/guide-security.md`](./docs/guide-security.md) 与 [`docs/authentication.md`](./docs/authentication.md)。

---

## 7. 扩展机制

`cloudbaseone.config.ts` 声明 `groups`、`enabledModules` 与 `loginMethods`（当前 `groups: []`、`enabledModules: []`、`loginMethods: ['email', 'sms', 'google', 'wechat', 'github']`）。`packages/register/aggregate.ts` 通过 `import.meta.glob` 扫描 `@modules/*/*/pages/**/*Page.tsx`、`@modules/*/*/pages/**/*.page.ts` 与 `@modules/*/*/module.ts`，按 `groups` 与 `enabledModules` 过滤；模块通过 `defineModule` 定义并向路由、菜单组和仪表盘组件注册。`groups` 置空即得到纯默认项目；内置功能页不受该配置影响。

---

## 8. 测试与质量门禁

`__tests__/` 共 28 个 `*.test.ts`，Vitest 配置 `environment: 'node'`，覆盖云函数路由、认证、内容、配置、日志、服务工具与登录 Hook 编排；无 React 组件测试。提交前执行 `pnpm run lint`、`pnpm run typecheck`、`pnpm run test`。

---

## 9. 文档索引

| 文档 | 内容 |
| --- | --- |
| [`docs/index.md`](./docs/index.md) | 全量文档索引与文档-代码一致性约定 |
| [`docs/guide-standards.md`](./docs/guide-standards.md) | 当前代码开发规范事实基线 |
| [`docs/guide-security.md`](./docs/guide-security.md) | 当前安全实现规范与未实现项事实表 |
| [`docs/guide-page-module.md`](./docs/guide-page-module.md) | 页面模块结构与编写规范（入口、Hook 三件套、layout 与 block 边界） |
| [`docs/framework.md`](./docs/framework.md) | 框架底座、启动链路与注册契约 |
| [`docs/guide-custom-api.md`](./docs/guide-custom-api.md) | 自定义 API 与扩展指南（参数与方法、OpenAPI 3.1、鉴权与限流、错误码） |
| [`docs/authentication.md`](./docs/authentication.md) | 认证机制、端点与错误码 |
| [`docs/options.md`](./docs/options.md) | 系统配置机制与端点 |
| [`docs/logging.md`](./docs/logging.md)、[`docs/media.md`](./docs/media.md) | 日志审计与媒体库说明 |
| [`scripts/README.md`](./scripts/README.md) | 脚本命令、环境变量与排查 |
