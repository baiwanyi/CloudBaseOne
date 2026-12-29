# 开发规范手册

| 项 | 值 |
| --- | --- |
| 状态 | 生效 |
| 版本 | 2.0.0 |
| 日期 | 2026-12-24 |
| 适用范围 | `cloudbaseone` 全仓：`apps/`、`packages/`、`cloudfunctions/`、`__tests__/` |
| 事实来源 | 本仓库源码；代码与文档冲突时以代码实际实现为准并同步修订文档 |
| 需求等级 | RFC 2119：必须（MUST）、禁止（MUST NOT）、应当（SHOULD）、可以（MAY） |

---

## 目录

- [1. 概述](#1-概述)
- [2. 仓库结构与路径别名](#2-仓库结构与路径别名)
- [3. 前端页面与路由](#3-前端页面与路由)
- [4. 组件与样式](#4-组件与样式)
- [5. 数据层与 Hooks](#5-数据层与-hooks)
- [6. 类型与编码规范](#6-类型与编码规范)
- [7. 云函数与数据库](#7-云函数与数据库)
- [8. 测试与命令](#8-测试与命令)
- [9. 事实核查摘要](#9-事实核查摘要)

---

## 1. 概述

### 1.1 目标读者与用途

| 项 | 说明 |
| --- | --- |
| 目标读者 | 在 `cloudbaseone` 中开发前端页面、云函数与共享包的工程师及 AI 辅助编码工具 |
| 用途 | 记录当前代码的实际结构、调用契约与编码约定，作为新增代码与评审的事实基线 |
| 使用方式 | 按章节定位对应层级的约定，文内路径与行号可直接作为代码索引 |

### 1.2 需求等级与冲突裁决

| 等级 | 含义 |
| --- | --- |
| 必须 / 禁止 | 现行代码的强约束，由 ESLint/TypeScript 或框架入口契约强制 |
| 应当 | 现行代码普遍遵循的约定，偏离时须在评审中说明 |
| 可以 | 现行代码允许的可选组织方式 |

冲突时按「安全红线 > 现行代码 > 本手册 > 历史文档」裁决。

### 1.3 技术栈事实

| 层 | 实际选型 | 代码依据 |
| --- | --- | --- |
| 前端 | React 19、Vite 8、React Router 8、TanStack Query 5、Tailwind CSS 4、shadcn/ui（`@base-ui/react`） | `package.json:26-57`、`apps/vite.config.ts` |
| HTTP | `@packages/http` 基于原生 `fetch` 的 `HttpClient`，非 axios | `packages/http/http-client.ts:1` |
| 认证 | `@cloudbase/js-sdk` 4.1.0-beta.4 + `cloudsdkone` 适配层 | `apps/src/cloudbase/provider.tsx:25-37` |
| 后端 | CloudBase Web/事件云函数 + `cloudfunctionone/runtime` | `cloudfunctions/*/index.ts` |
| 数据 | CloudBase 文档库 + PostgreSQL RPC/RLS（`PG_SCHEMA` 控制基座 schema，默认 `cbos`；业务模块 schema 在 `modules/<group>/module.ts` 声明，留空回退 `PG_SCHEMA`；`packages/database/schema/*.sql` 全新建库、`packages/database/migrations/*.sql` 增量更新） | `packages/database/` |
| 测试 | Vitest 5，`environment: 'node'` | `vitest.config.ts` |

---

## 2. 仓库结构与路径别名

### 2.1 顶层结构

```text
cloudbaseone/
├── apps/                    # 前端 SPA（入口 apps/src/main.tsx）
│   ├── scripts/             # 数据库与 CloudBase 初始化脚本
│   ├── public/locales/      # 国际化词条
│   └── src/                 # pages / hooks / services / cloudbase / layouts / blocks / register / types / utils
├── packages/                # 共享代码
│   ├── components/          # 业务通用封装组件（14 个）
│   ├── blocks/              # 通用交互块（4 个）
│   ├── shadcn/ui/           # shadcn CLI 生成原语（63 个）
│   ├── contracts/           # 框架级公共契约与权限码（业务模块契约放 modules/<name>/<name>.contracts.ts）
│   ├── http/                # fetch 内核与 V4 响应解包
│   ├── fn/                  # 云函数公共会话、日志、配置
│   ├── database/            # 底座 SQL 迁移与种子（业务模块 SQL 放 modules/<name>/database/）
│   └── register/            # 模块注册与约定式扫描
├── cloudfunctions/          # 内置 auth / content / options / system / auditor，及各业务模块同名云函数
├── modules/                 # 自包含业务模块（<name>.contracts.ts / services / database / pages）
└── __tests__/               # *.test.ts
```

### 2.2 目录层级约定

| 目录 | 层级 | 用途 | 实例 |
| --- | --- | --- | --- |
| `hooks/` | 全项目公共 | 跨页面复用的通用 Hook，由 `apps/src/hooks/index.ts` 统一导出 | `apps/src/hooks/`（13 个） |
| `layouts/` | 全项目公共 | 跨页面复用的布局与全局 Provider | `apps/src/layouts/`（9 个） |
| `hook/` | 模块/页面私有 | 仅服务所属模块或页面的业务 Hook，不从公共入口导出 | `apps/src/pages/Auth/hook/`、`Content/hook/`、`Logging/hook/`、`Options/hook/` |
| `layout/` | 模块/页面私有 | 仅服务所属模块或页面的布局、表格与对话框子组件 | `apps/src/pages/Options/layout/`、`Auth/layout/` |

必须按层级区分，禁止混用：全项目复用能力放 `hooks/` 与 `layouts/`，单个模块或页面私有能力放 `hook/` 与 `layout/`；页面私有 Hook 不得由 `apps/src/hooks/index.ts` 导出。

### 2.3 路径别名

`tsconfig.base.json:21` 与 `apps/vite.config.ts:56` 一致：

| 别名 | 指向 | 说明 |
| --- | --- | --- |
| `@apps/*` | `./apps/src/*` | 前端源码 |
| `@components/*` | `./packages/shadcn/*` | shadcn 原语，如 `@components/ui/dialog` |
| `@packages/*` | `./packages/*` | 共享包，如 `@packages/components/Dialog` |
| `@modules/*` | `./modules/*` | 自包含业务模块（契约、服务、数据库脚本与页面均在模块目录内） |

`vitest.config.ts:9` 额外将 `cloudfunctionone/*`、`cloudsdkone` 映射到上级 workspace 源码与桩文件。**不存在** `@shared/*`、`@backend/*` 别名。

---

## 3. 前端页面与路由

### 3.1 页面目录实况

`apps/src/pages/` 当前共 31 个文件，主要有两种形态：

```text
复杂页面（Options 为样板）：
pages/Options/
├── OptionsPage.tsx           # 默认导出 OptionsPage（适配 lazy()）
├── Options.types.ts          # 页面级类型
├── hook/                     # 单数目录：useOptionsQuery / useOptionsMutations / useOptions / usePublicOptions
└── layout/                   # OptionsTable / OptionEditorDialog / OptionDeleteDialog

简单页面：
pages/Dashboard/index.tsx
pages/Errors/Forbidden.tsx

非 CRUD 页面：
pages/Auth/LoginPage.tsx          # 同目录另有 RegisterPage.tsx、Auth.types.ts、hook/、layout/、block/
```

| 约定 | 说明 | 代码依据 |
| --- | --- | --- |
| 页面入口 | 入口文件（`index.tsx` 或 `XXXPage.tsx`，自定义模块统一为 `XXXPage.tsx`）使用 `export default`，以满足 `lazy()` 的 `{ default: ComponentType }` 契约 | `apps/src/register/router.ts:58-73`；10 处 `export default` 全部为页面入口 |
| 页面组件命名 | 页面入口组件统一采用 `XXXPage` 命名（如 `OptionsPage`、`DashboardPage`、`NotFoundPage`、`ForbiddenPage`），与目录或页面职能对应 | `apps/src/pages/Options/OptionsPage.tsx:17`、`apps/src/pages/Dashboard/index.tsx:12`、`apps/src/pages/Errors/NotFound.tsx:13`、`apps/src/pages/Errors/Forbidden.tsx:13` |
| 子组件 | 命名导出；页面私有 Hook 与子组件置于 `hook/`、`layout/`、`block/`（另有 `components/`），遵循 §2.2 层级约定 | `apps/src/pages/Options/layout/OptionsTable.tsx`、`apps/src/pages/Auth/block/FieldError.tsx`、`apps/src/pages/Content/components/RichTextEditor.tsx` |
| 页面类型 | 抽到 `Xxx.types.ts` 或组件文件内；当前为 `Options/Options.types.ts` 与 `Auth/Auth.types.ts` 两个页面级类型文件 | `apps/src/pages/Options/Options.types.ts`、`apps/src/pages/Auth/Auth.types.ts` |
| 公共 hooks | `apps/src/hooks/index.ts` 统一导出，明确注释「页面专属业务 Hook 位于各自页面目录的 hook/ 下，不从本入口导出」 | `apps/src/hooks/index.ts:1-5` |

### 3.2 路由注册

内置路由静态登记于 `apps/src/register/router.ts:20-110` 的 `BUILTIN_ROUTES`，每项含 `path`、`title`、可选 `permission` 与 `component: () => import(...)`：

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

`buildAppRouter(register)`（`apps/src/register/router.ts:129`）挂载 `/auth/login`、`/auth/register`、`/403` 与 `*` 兜底，主布局挂 `authLoader`，带 `permission` 的路由挂 `permissionLoader`。页面路由不带 `/content` 前缀；`/content/*` 仅为内容云函数的网关端点前缀。

- 侧边栏菜单**不来自静态路由表**：`apps/src/layouts/AppSidebar.tsx:92` 通过 `usePublicMenus()` 读取数据库菜单，经 `buildMenuSections()` 分组并按 `getPermissionKeys()` 过滤。
- 扩展模块通过 `packages/register/aggregate.ts` 的 `import.meta.glob('@modules/*/pages/**/*Page.tsx')` 与 `import.meta.glob('@modules/*/pages/**/*.page.ts')` 约定式发现；`ModuleDefinition.options` 声明可添加配置项目录，汇总为 `moduleOptions` 供 `/options` 管理页二级下拉选择，不自动播种；`cloudbaseone.config.ts:9` 的 `enabledModules: []` 表示加载全部已发现模块；`modules/` 下已按业务域拆分为 `product`、`scene`、`agent`、`order`、`payment` 等自包含模块，目录归属约束见 [`guide-custom-module.md`](./guide-custom-module.md) §4.8。
- 路由常量在 `apps/src/utils/constants.ts:13` 的 `ROUTES`；**不存在** `PAGE_TITLES`、`buildRouteConfig()`、`ROUTE_COMPONENTS`、`ROUTE_MENU`。

---

## 4. 组件与样式

### 4.1 组件分层

| 层级 | 路径 | 用途与代表组件 |
| --- | --- | --- |
| 原语层 | `@components/ui/*`（`packages/shadcn/ui/`，63 个） | `dialog`、`table`、`select`、`combobox`、`input-group`、`field`、`pagination`、`card`、`button` 等 |
| 封装层 | `@packages/components/*`（14 个） | `Button`、`Dialog`、`Empty`、`Alert`、`AlertDialog`、`Badge`、`Loading`、`OptionSelect`、`SearchCombobox`、`ActionPopover`、`DatePicker`、`Switch`、`Toast`、`Image` |
| 交互块 | `@packages/blocks/*`（4 个） | `DeleteConfirmButton`、`LoadMoreButton`、`LoadMoreSentinel`、`ButtonLoadingContent` |
| 布局层 | `@apps/layouts/*`（9 个） | `AppPage` 插槽家族、`AppLayout`、`AppHeader`、`AppSidebar`、`AppMeta`、`AppToaster`、`DisplayComponent`、主题/语言 Provider |

`AppPage`（`apps/src/layouts/AppPage.tsx:231`）导出 `AppPage`、`AppHeader`、`AppTitle`、`AppDescription`、`AppAction`、`AppContent`、`AppFooter`、`AppMenu`、`AppMessage`，为组合式插槽布局，不是单一配置组件。

页面主体区错误统一使用 `AppMessage`（`apps/src/layouts/AppPage.tsx:151`，透传 `AlertProps`）：将读取与操作错误合并为单一 `pageMessage`，置于 `AppHeader` 之后、`AppContent` 之前，以 `<AppMessage title={pageMessage} variant="destructive" />` 显示（依据：`apps/src/pages/Options/OptionsPage.tsx:58`）；禁止在页面主体内联 `<p className="... text-destructive">` 错误段落，弹窗内与表单字段级错误除外（详见 `guide-page-module.md` L-06）。

`Dialog` 封装（`packages/components/Dialog.tsx:36`）支持 `open/onOpenChange/title/description/onConfirm/isLoading/confirmLabel/confirmType/size/trigger`；页面亦直接使用 `@components/ui/dialog` 与 `@components/ui/alert-dialog`（如 `Options/layout/OptionEditorDialog.tsx:10`）。

**代码中不存在**：`DataTable`、`Column<T>`、`createSortColumn`、`createStatusColumn`、`StatusToggle`、`@apps/components/shared/*` 目录、shadcn `<Form />` 组件（有 `@components/ui/field`）。列表使用 `@components/ui/table` 手写，分页按钮亦手写（如 `Logging/index.tsx:164-174`）。

### 4.2 表单与样式

| 项 | 实际实现 | 代码依据 |
| --- | --- | --- |
| 表单状态 | `useState` 受控字段 + 原生 `<form onSubmit>`；`react-hook-form` 与 `@hookform/resolvers` 仅在 `package.json` 声明，源码 0 处引用 | `apps/src/pages/Options/hook/useOptionsMutations.ts:124`、`Content/index.tsx:97` |
| 输入校验 | zod 用于 Auth 表单与后端请求体；CRUD 页面表单无 zod | `apps/src/pages/Auth/hook/useLogin.ts:37-50` |
| 样式 | Tailwind CSS 4 + `@theme inline` + `oklch()` 颜色变量；图标 `tabler`；主题 base-nova | `apps/src/globals.css:1-8`、`components.json:3` |

---

## 5. 数据层与 Hooks

### 5.1 请求链路

```mermaid
flowchart LR
    H["页面 hook/ 或 useQuery"] --> S["apps/src/services/*"]
    S --> R["apps/src/utils/request.ts"]
    R --> C["@packages/http HttpClient<br/>原生 fetch + 10s 超时 + Bearer 认证头 + 401 恢复"]
    C --> F["cloudfunctions/* defineFunction"]
    F --> U["V4 包络 {requestId, code, message, result}"]
    U --> W["unwrapFunctionResponse"]
    W --> H
```

- `apps/src/utils/request.ts` 创建 `HttpClient`，注入 `API_BASE_URL`（默认 `/api`）、`getAuthHeaders`（读取 CloudBase Auth 令牌）、`unwrapFunctionResponse`；`requestWithTenant` 拼接路径前缀发送 POST，租户由服务端身份推导。
- `buildQuery`（`apps/src/utils/query.ts:11`）按白名单序列化查询参数，空串与 `undefined` 跳过、数字 0 保留。
- `packages/http/api-response.ts:22` 的 `unwrapFunctionResponse` 以 `result in body` 判定成功（`result: null` 亦为成功），失败抛 `ApiBizError(code, message)`；HTTP 层错误抛 `RequestStatusError(status, message)`。
- 前端 SDK 仅用于认证与媒体直传（`apps/src/hooks/useMediaUpload.ts` 的 `uploadToSignedUrl`，由服务端 presign/confirm 权威校验），业务读写全部经云函数 HTTP 端点。

### 5.2 页面 Hook 模式

现行代码以 `useQuery` 读取 + 普通 async 函数 `runMutation` 写入为主，成功后 `invalidateQueries`；**仅 `useOperationLogs.ts:63-65` 使用 `useMutation`**（CSV 导出）。

```ts
const invalidate = (): Promise<void> => queryClient.invalidateQueries({ queryKey: LIST_KEY })

const runMutation = (task: () => Promise<unknown>): Promise<MutationResult> =>
    task()
        .then(async () => { await invalidate(); return { ok: true, error: null } })
        .catch((error: unknown) => ({
            ok: false,
            error: error instanceof Error ? error.message : '操作失败',
        }))
```

`queryKey` 以资源与视图分层：

| 页面 Hook | queryKey | 代码依据 |
| --- | --- | --- |
| `useOptionsQuery` | `['options','admin','list']` | `apps/src/pages/Options/hook/useOptionsQuery.ts:12` |
| `usePublicOptions` | `['options','public',normalizedKeys]` | `apps/src/pages/Options/hook/usePublicOptions.ts:29` |
| `useContentAdmin` | `['content','admin','list',postType,'list']`、`['content','admin','detail']` | `apps/src/pages/Content/hook/useContentAdmin.ts:12-13,32` |
| `usePublicContent` | `['content','public',postType,'list']`、`['content','public',slug,'detail']` | `apps/src/pages/Content/hook/usePublicContent.ts:18,36` |
| `useOperationLogs` | `['operation-logs','list',tab,keyword,page]`、`['login-logs','list',keyword,page]` | `apps/src/pages/Logging/hook/useOperationLogs.ts:42,48` |

全局 `QueryClient` 配置（`apps/src/utils/query-client.ts:8`）：`retry: 1`、`refetchOnWindowFocus: false`、`staleTime: 30_000`。

### 5.3 公共 Hooks 清单

`apps/src/hooks/` 共 13 个 Hook（由 `index.ts` barrel 统一导出）：

| Hook | 用途 |
| --- | --- |
| `usePagination` | `page`/`setPage`/`getTotalPages`/`pageSize`/`reset`，默认 `pageSize = 20`，不读取业务配置 |
| `useFormDialog` | `isOpen`/`editingItem`/`formData`/`openCreate`/`openEdit`/`close` |
| `useDeleteConfirm` | 删除目标与确认回调 |
| `useTable` | 表格分页、排序、关键字、筛选状态与 `params` |
| `useSortSwap` | 排序上移/下移 |
| `useDebounce`、`useCountdown` | 防抖与倒计时 |
| `useIntersectionObserver`、`useIsMobile` | 无限滚动哨兵与移动端断点 |
| `usePublicMenus`、`useSiteMeta` | 数据库菜单与站点元信息查询 |
| `useTheme`、`useTranslation` | 主题切换与词条懒加载 |

**代码中不存在**：`useTreeExpand`、`useFileUpload`。

### 5.4 分页约定

后端分页：`system/lib/log.service.ts:25-41` zod 校验 `page`/`pageSize`（默认 20），返回 `{ list, total, page, pageSize }`；`content/routes/fields.ts:16-20` 校验 `limit`（1–100，默认 20）与 `offset`（默认 0）。`apps/src` 中的 3 处 `.slice()` 均非列表分页（`menu-sections.ts:23`、`useMediaAdmin.ts:31`、`Logging/index.tsx:147`）。

---

## 6. 类型与编码规范

### 6.1 类型组织

| 位置 | 内容 |
| --- | --- |
| `packages/contracts/` | 框架级公共契约：`api-response.ts`、`auth.ts`、`content.ts`、`endpoints.ts`、`logging.ts`、`permission.ts`、`tenant.ts`；业务模块契约放 `modules/<name>/<name>.contracts.ts` |
| `apps/src/types/` | 前端局部类型：`button.ts`、`dashboard.ts`、`form.ts`、`oauth.ts`、`register.ts`、`themes.ts` |
| `apps/src/services/` | 服务层自有 DTO，如 `OptionDto`（`options.service.ts:11`） |
| `apps/src/pages/*/` | 页面级类型（`Options.types.ts`）或组件文件内 Props 接口 |
| `modules/<name>/` | 模块自包含契约与类型：`<name>.contracts.ts`、页面 `Xxx.types.ts` 与组件 Props 接口 |

### 6.2 强制风格

`eslint.config.mjs` 与 `.prettierrc.json` 的配置事实：

| 项 | 规则 | 依据 |
| --- | --- | --- |
| 语法 | `strict: true`、`verbatimModuleSyntax: true`、`erasableSyntaxOnly: true`、`noUnusedLocals/Parameters: true` | `tsconfig.base.json` |
| 格式 | 4 空格缩进、单引号、无分号、`printWidth: 120`、`trailingComma: all`、LF | `eslint.config.mjs`、`.prettierrc.json` |
| 命名 | 布尔变量 `is/should/has/can/did/will` 前缀；接口禁止 `I` 前缀；枚举成员 `UPPER_CASE` | `eslint.config.mjs` `@typescript-eslint/naming-convention` |
| 导入顺序 | `builtin → external → internal → sibling → index → type`，组内字母升序不区分大小写，`newlines-between: never`；`import-x/first/no-duplicates/newline-after-import` | `eslint.config.mjs` |
| 行内配置 | `linterOptions.noInlineConfig: true`，源码 0 处 `eslint-disable` | `eslint.config.mjs` |
| 文件头 | 三段式中文 JSDoc（描述 / 复用约定 / 关键约束）；`apps/src` 89 个 `.ts/.tsx` 中 87 个首行为 `/**` | `apps/src/register/router.ts:1-5`、`apps/src/hooks/index.ts:1-5` |
| `'use client'` | 60 个 `apps/src` 文件含该指令，通常位于头注释之后或首行 | `apps/src/cloudbase/guards.ts` 等 |
| 导出 | 业务模块命名导出；10 处 `export default` 全部为页面入口 | `apps/src/register/router.ts:58-73` |

**生成器例外**：`packages/shadcn/**` 被 ESLint 与 Prettier 同时忽略，为 CLI 生成物，使用 2 空格缩进、双引号、无文件头注释（如 `packages/shadcn/ui/button.tsx:1`）。

---

## 7. 云函数与数据库

### 7.1 云函数清单

| 函数 | 触发器 | 职责 | 入口 |
| --- | --- | --- | --- |
| `auth` | HTTP `/auth` | 当前用户探测、登录上报与租户员工/角色/登录日志管理（Bearer 身份 + 租户 RPC） | `cloudfunctions/auth/index.ts`、`routes/tenant.ts` |
| `content` | HTTP `/content` | 内容、媒体、菜单的读写与公开查询 | `cloudfunctions/content/index.ts`、`routes/` |
| `options` | HTTP `/options` | 系统配置、密钥加密、审计与内部接口 | `cloudfunctions/options/index.ts`、`routes/` |
| `system` | HTTP `/system` | 操作日志、登录日志查询与 CSV 导出 | `cloudfunctions/system/index.ts`、`routes.ts` |
| `auditor` | 事件 | 扫描失败审计队列并输出告警摘要 | `cloudfunctions/auditor/index.ts` |

统一入口使用 `cloudfunctionone/runtime/core` 的 `defineFunction`（如 `cloudfunctions/content/index.ts:24`）：配置 `pathPrefix`、`createScope`、`routes`、`securityHeaders: DEFAULT_SECURITY_HEADERS`、`normalizeError`、`onCompleted`。

路由为对象数组 `{ method, path, guards, handler }`（如 `cloudfunctions/content/routes/admin.ts:26-37`）；请求体校验用 zod `safeParse`，失败返回 400 `PARAMS_INVALID`（`cloudfunctions/content/routes/fields.ts:84`、`cloudfunctions/options/routes/fields.ts:36`）。

### 7.2 响应包络与错误码

`cloudfunctions/*/lib/response.ts` 统一封装 `okResponse(requestId, data)` / `failResponse(requestId, code, message)`，采用 V4 四字段包络：

```json
{ "requestId": "...", "code": "...", "message": "...", "result": {} }
```

成功带 `result` 字段，失败仅含 `code`、`message`、`requestId`。常见业务码：`PARAMS_INVALID`、`NOT_FOUND`、`METHOD_NOT_ALLOWED`、`FORBIDDEN`、`INTERNAL_ERROR`、`SERVICE_UNAVAILABLE`、`PAYLOAD_TOO_LARGE`、`CONTENT_TYPE_INVALID`；未知异常返回固定文案，不回显堆栈。**不存在** `{ error: true, message, details? }` 格式。

### 7.3 数据库访问

- **CloudBase 文档库**：`packages/fn/logging-store.ts`、`cloudfunctions/options/lib/store.ts` 使用 `DatabaseService.collection(...)` 条件更新/查询。
- **PostgreSQL RPC**：`cloudfunctions/content/lib/rpc.ts`、`packages/fn/tenant-session.ts` 均通过 `RdbService.rpc(fn, args)` 传命名参数；全新建库 SQL 定义于 `packages/database/schema/0011_tenant_auth_rpc.sql`、`0005_content_rpc.sql`，增量更新位于 `packages/database/migrations/`，入参走占位符、函数 `SECURITY DEFINER` 并撤销 `PUBLIC` 权限、仅授 `service_role`。
- **RLS**：`packages/database/schema/0003_content_rls.sql` 与 `0010_tenant_auth_domain.sql` 启用并 FORCE RLS，按 `tenant_id = current_setting('app.current_tenant', true)::bigint` 隔离。
- **公共包**：`packages/fn/` 提供 `tenant-auth.ts`、`tenant-session.ts`、`security-headers.ts`、`logging.ts`、`logging-store.ts`、`logging.constants.ts`、`logging.types.ts` 等。

---

## 8. 测试与命令

`__tests__/` 共 40 个 `*.test.ts`（含 `tenant-routes.test.ts`、`tenant-auth.test.ts`、`content.test.ts`、`options.test.ts`、`guards.test.ts`、`useRegister.test.ts`、`logging.test.ts`、`login-log.test.ts` 等）；Vitest 配置 `environment: 'node'`、`include: ['__tests__/**/*.test.ts']`，无 React 组件测试（未安装 `@testing-library/react` 与 jsdom）。

所有脚本通过 `pnpm` 执行（`package.json:10-25`）：

| 命令 | 作用 |
| --- | --- |
| `pnpm run dev` / `build` / `preview` | Vite 开发、构建与预览；生产构建注入 CSP meta |
| `pnpm run lint` / `typecheck` / `test` | ESLint、TypeScript 类型检查、Vitest |
| `pnpm run format` / `format:check` | Prettier 格式化与检查 |
| `pnpm run cloudbase:init` / `build` / `verify` / `deploy` | 环境初始化与云函数构建、校验、部署 |

---

## 9. 事实核查摘要

以下旧规范中的条目在 `cloudbaseone` 代码中**不存在**，新增代码不得按这些名称引用：

| 类别 | 不存在的实现 |
| --- | --- |
| 后端 | NestJS `@Controller`/`@Module`/`@Injectable`、PrismaService、Express 中间件、`{ error: true, message, details? }` |
| 前端请求 | `axios`、`apps/utils/axios.ts`、`apiClient` 实例 |
| 组件 | `DataTable`、`Column<T>`、`StatusToggle`、`@apps/components/shared/*`、`@components/ui/form.tsx` |
| 路由 | `PAGE_TITLES`、`buildRouteConfig()`、`ROUTE_COMPONENTS`、`ROUTE_MENU` |
| Hooks | 页面级 `hooks/`（复数）目录（页面私有能力应使用 `hook/`）、`useTreeExpand`、`useFileUpload` |
| 别名与工具 | `@shared/*`、`@backend/*`、`/shared/utils`、`/shared/types`、`paginationQuerySchema` |
| 表单 | `react-hook-form` 与 `@hookform/resolvers` 的源码调用 |
