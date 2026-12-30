# 框架底座说明（Framework Guide）

| 元数据 | 值 |
|---|---|
| 状态 | 已实施 |
| 版本 | 1.0.0 |
| 日期 | 2026-12-23 |
| 适用范围 | `apps/`、`packages/`、`modules/`、`cloudfunctions/`、`scripts/`、`__tests__` |
| 事实来源 | 以当前代码实际实现为准 |

适用对象：在 `apps/` 与 `modules/` 上开发业务模块的前端工程师。

---

## 1. 目录职责

| 路径 | 职责 |
|---|---|
| `apps/index.html` | 应用 HTML 壳，挂载 `#root` 并加载 `src/main.tsx` |
| `apps/vite.config.ts` | 唯一构建配置：别名、环境变量注入、`/api` 代理与产物目录 |
| `apps/src/main.tsx` | 启动入口：聚合扩展注册、构建路由、挂载 Provider |
| `apps/src/register/` | 注册运行时：内置路由表、扩展契约转路由、Provider 与读取 Hook |
| `cloudbaseone.config.ts` | 项目根站点配置：自定义模块启停列表与登录方式 |
| `apps/src/pages/Auth/` | 登录页、登录/改密/空闲超时 Hook 与字段布局 |
| `apps/src/pages/{Dashboard,Content,Options,Logging,Users,Roles}/` | 内置功能页：仪表盘首页、内容管理、系统配置、日志审计、用户管理与角色权限 |
| `apps/src/cloudbase/` | SDK 初始化、认证门面与适配器、网关地址、路由守卫、OAuth 桥接、会话缓存与就绪状态 |
| `apps/src/hooks/` | 通用前端 hooks：防抖、表格、分页、主题、i18n 等 |
| `apps/src/layouts/` | 应用级布局与全局外壳：路由外壳、导航结构、页级容器、head 元信息包装、全局挂载项，以及主题/语言 Context 与 Provider |
| `apps/src/blocks/` | 本应用业务块：由基础组件组合成的可复用 UI 单元，通过 props 注入数据与回调，不承担路由、全局状态与 Provider 职责 |
| `apps/src/services/` | 基础服务：认证登录、会话探测、系统配置与内容读取 |
| `apps/src/types/` | 公共类型：注册契约、仪表盘、主题与表单 |
| `apps/src/utils/` | 请求工具、响应解包、缓存实例与常量 |
| `packages/register/` | 扩展约定式注册基础设施：自定义页面扫描、模块声明与聚合 |
| `packages/contracts/` | 前后端共享 DTO、权限码与端点常量 |
| `packages/shared-types/` | 全局类型声明与站点配置契约 |
| `packages/fn/`、`packages/http/` | 云函数通用基础设施、前端请求内核 |
| `packages/blocks/`、`packages/components/`、`packages/shadcn/` | 业务块、通用组件与 UI 基础组件 |
| `modules/<group>/<name>/` | 套件大模块下的小模块：页面、元数据与模块声明，按 `groups` 与 `enabledModules` 启停 |
| `cloudfunctions/` | 云函数：`auth`（认证）、`content`（内容）、`options`（系统配置） |
| `packages/database/` | PostgreSQL 迁移（`migrations/`）与种子（`seeds/`） |
| `scripts/` | 数据库与云开发初始化脚本 |
| `__tests__/` | 单元与契约测试 |
| `public/locales/` | 中英文词条字典，供 `useTranslation` 懒加载 |

### 1.1 布局与业务块边界

- `layout / layouts` 承担应用或路由级结构职责：外壳、导航、页级容器、head 元信息、全局挂载项与 Context/Provider，通常由路由或启动入口直接引用并持有全局上下文。
- `block / blocks` 承担可复用 UI 业务块职责：组合多个基础组件形成固定交互范式（如账号设置弹窗、改密弹窗、删除确认按钮），通过 props 接收数据与回调，不绑定特定路由，也不持有全局 Provider。
- 跨应用与自定义模块复用的业务块沉淀到 `packages/blocks/`；仅本应用使用的业务块放在 `apps/src/blocks/`。两类业务块均不直接访问数据库或管理密钥，业务数据经服务层或 Hook 注入。

---

## 2. 启动链路

```mermaid
flowchart LR
    A["main.tsx"] --> B["readCloudBaseConfig()"]
    B --> C["buildAggregatedRegister()"]
    C --> D["buildAppRouter(appRegister)"]
    D --> E["registerUnauthorizedRecovery()"]
    E --> F["CloudBaseAppProvider"]
    F --> G["BuildAppRegister"]
    G --> H["QueryClientProvider"]
    H --> I["RouterProvider"]
```

- `readCloudBaseConfig()` 读取 `CLOUDBASE_ENV_ID` 与 `VITE_PUBLISHABLE_KEY`。
- `buildAggregatedRegister()` 仅扫描 `modules` 下的自定义页面与模块，按 `enabledModules` 启停；内置功能路由由 `apps/src/register/router.ts` 的 `BUILTIN_ROUTES` 静态登记。
- `registerUnauthorizedRecovery()` 注册 401 恢复链。
- `CloudBaseAppProvider` 以 `persistence: 'local'` 初始化 SDK，并注册 SDK 访问令牌读取器。

未配置 `CLOUDBASE_ENV_ID` 时框架页面仍可渲染，`useCloudBaseReady()` 返回未就绪状态；需要 CloudBase 能力的组件应先判断就绪状态。强制校验配置时调用 `resolveCloudBaseConfig()`。

---

## 3. 后台布局与鉴权

| 路径 | 职责 |
|---|---|
| `apps/src/layouts/AppLayout.tsx` | 后台外壳：侧边栏、顶栏与 `Outlet` 内容区，挂载空闲超时 Hook |
| `apps/src/layouts/AppSidebar.tsx` | 按数据库菜单分组渲染导航，并按会话权限码过滤菜单项 |
| `apps/src/layouts/AppHeader.tsx` | 顶栏：侧栏开关、主题/语言切换与用户菜单，读取会话用户状态 |
| `apps/src/utils/menu-sections.ts` | 从数据库菜单项构建侧边栏分组 |
| `apps/src/cloudbase/session.ts` | 会话缓存工具：仅存白名单用户字段与权限键 |
| `apps/src/cloudbase/guards.ts` | 路由守卫与判定逻辑：认证优先、精确权限码匹配，合并并发会话探测 |
| `apps/src/pages/Auth/LoginPage.tsx` | 登录页：手机号密码、邮箱/短信 OTP 与 OAuth 跳转，成功后调用 `/auth/currentUser` 写会话 |
| `apps/src/pages/Errors/` | 403 与 404 页面 |

- 路由结构：`/auth/login` 独立渲染；`/` 挂载 `AppLayout` 并作为子路由容器，其下挂载扁平化的内置功能路由（`/`、`/posts`、`/pages`、`/sites`、`/post/:publicId`、`/categories`、`/tags`、`/type/:postType`、`/sites/:id`、`/options`、`/logs`、`/snapshots`、`/users`、`/roles`、`/uploads`）与扩展聚合路由；未匹配路径落到 404。
- `authLoader` 探测会话，未认证重定向到登录页并带站内 `redirect_to`；`permissionLoader` 校验权限码，不足跳 403。
- 401 时请求层调用 `authService.sessionCheck()`（`/auth/currentUser`）探测会话，有效则幂等重试一次，失效则清理本地缓存。
- 认证后端位于 `cloudfunctions/auth/`（当前用户探测、登录上报与租户员工/角色/登录日志管理；Bearer 身份解析与租户 RPC）；业务云函数通过 Bearer 身份 + 权限码鉴权。
- 用户资料与权限来自 PostgreSQL `cbos.tenant_user` / `cbos.login_log`（权限矩阵在 `packages/contracts/permission.ts`），旧 `cbos.users/roles/permissions` 已退役；接口契约见 `packages/contracts/`。

---

## 4. 注册契约

内置功能页放在 `apps/src/pages/<Feature>/index.tsx`，由 `apps/src/register/router.ts` 的 `BUILTIN_ROUTES` 静态登记路径、标题与权限码（`Dashboard` → `/`、`Content` → `/posts`、`Sites/Detail` → `/sites/:id`、`Uploads` → `/uploads`、`Options` → `/options`、`Logging` → `/logs`、`Users` → `/users`、`Roles` → `/roles`）；新增内置页直接追加该清单，不经扩展扫描。

### 4.1 自定义模块使用方法

自定义页面与业务模块放在项目根 `modules/<group>/<name>/`，别名 `@modules/*` 指向 `modules/*`。框架构建期自动扫描，无需在 `apps/src/register/router.ts` 登记路由。

```text
modules/<group>/
├─ module.ts                # 大模块统一声明：defineGroupModule 聚合各小模块声明
└─ <name>/                  # 小模块：页面、服务、数据库、契约（不再单独提供 module.ts）
   └─ pages/
   ├─ XXXPage.tsx            # → /<name>（默认导出 XXXPage 组件，懒加载页面组件）
   ├─ XXX.page.ts            # 同前缀 PageMeta：标题、路径、权限与菜单标记
   └─ [id]/
      ├─ XXXPage.tsx         # → /<name>/:id
      └─ XXX.page.ts         # 动态页元数据
```

最小示例（以 `modules/mall/merchant/` 为例）：

```ts
// modules/mall/module.ts（每个大模块统一一个声明入口）
import { defineGroupModule } from '@packages/register/define-module'

export default defineGroupModule({
    name: 'mall',
    modules: [
        {
            name: 'merchant',
            group: { key: 'merchant', title: '商户管理', order: 40 },
            options: [
                { key: 'merchant_api_limit', group: 'merchant', desc: '商户接口限流阈值', valueType: 'number', defaultValue: '100' },
                { key: 'merchant_theme', group: 'merchant', desc: '商户主题', valueType: 'select', defaultValue: 'light', candidates: ['light', 'dark'] },
            ],
        },
    ],
})
```

```ts
// modules/mall/merchant/pages/Merchant.page.ts
import { MerchantPermission } from '../../merchant.contracts'
import type { PageMeta } from '@packages/register/types'

export default {
    title: '商户列表',
    path: '/merchant',
    group: 'merchant',
    permission: MerchantPermission.READ,
    isMenu: true,
} satisfies PageMeta
```

```tsx
// modules/mall/merchant/pages/MerchantPage.tsx
'use client'

import { AppPage } from '@apps/layouts/AppPage'
import type { ReactElement } from 'react'

export default function MerchantPage(): ReactElement {
    return <AppPage title="商户列表">商户内容</AppPage>
}
```

路径推导与元数据规则（以 `packages/register/aggregate.ts`、`resolve-path.ts` 为准）：

- `pages/**/*Page.tsx` 映射为路由，路径仅由目录决定，目录名即路径段，`[param]` 目录映射为动态段 `:param`；`path` 可覆盖推导结果，自定义页面不得与内置路由重复；
- 每个页面组件 `XXXPage.tsx` 必须有同前缀的 `XXX.page.ts` 元数据文件（同步加载，配对规则为 `replace(/Page\.tsx$/, '.page.ts')`），缺失会在启动期抛错；组件命名为 `XXXPage` 并保持默认导出以适配 `React.lazy`；
- `PageMeta` 支持 `title`（必填）、`path`、`group`、`permission`、`menuOrder`、`isMenu`、`hidden`；权限码使用 `@packages/contracts` 的 `PermissionCode`，由 `permissionLoader` 在路由层辅助拦截，真实鉴权以后端为准；
- 大模块 `modules/<group>/module.ts` 经 `defineGroupModule` 声明，`name` 必须与目录名一致，`modules` 数组中小模块 `name` 全局唯一；每个小模块条目可声明 `group` 分组、`routes` 补充路由、`widgets` `DashboardWidget[]`（契约见 `apps/src/types/dashboard.ts`，`id` 全局唯一）与 `options` 可添加配置项目录（支持 `string` / `number` / `select` / `multi_select` / `text` / `secret` 及 `defaultValue` / `candidates`，键名全项目唯一），不自动播种，由 `/options` 管理页按分类与未创建配置项二级下拉选择后写入 `cbos.system_config`；`menuGroups` 当前无渲染消费方，侧边栏菜单统一从数据库 `cbos.posts(post_type='menu')` 读取，需在菜单管理页同步维护路径、分组与权限码；
- 大模块与小模块均可声明 `schema`（业务模块 PostgreSQL schema，`A-Za-z0-9` 且最长 8 位），供模块 `database/` SQL 渲染使用；解析优先级为「小模块 `schema` > 大模块 `schema` > `PG_SCHEMA` > 默认 `cbos`」，未声明、`null`、空串与纯空白视为空并逐级回退，非空非法值在 `defineModule` / `defineGroupModule` 构造期抛错；`PG_SCHEMA` 仅用于基座 `packages/database/` SQL，不与业务模块共用配置项，业务模块 SQL 的渲染入口为 `scripts/pg-schema.ts` 的 `resolveModulePgSchema`。

启停与下线：

- `cloudbaseone.config.ts` 的 `enabledModules` 为空时加载全部已发现模块，否则按模块名白名单过滤自定义页面与模块声明；内置功能页不受影响；
- 模块名、路由路径、分组键重复会在启动期抛错，不做去重兜底；
- 移除模块目录或从 `enabledModules` 剔除即下线对应能力。

页面内可复用 `@apps/hooks`、`@apps/services`、`@apps/utils`、`@apps/cloudbase`、`@components/*` 与 `@packages/*`；通用能力应沉淀到 `packages/`，不在模块内重复实现。

`buildAppRouter` 将 `BUILTIN_ROUTES` 与聚合后的 `routes` 统一转为懒加载路由。

---

## 5. 构建与运行

### 5.1 命令

在项目根执行：

| 命令 | 用途 |
|---|---|
| `pnpm dev` | 启动 Vite 开发服务（端口 5173，`strictPort: true`） |
| `pnpm build` | 构建前端产物到 `dist/` |
| `pnpm preview` | 预览构建产物 |
| `pnpm typecheck` | 执行 `tsc6 --noEmit` |
| `pnpm lint` | 执行 ESLint |
| `pnpm test` | 执行 Vitest |
| `pnpm format` / `pnpm format:check` | Prettier 格式化与检查 |
| `pnpm cloudbase:init` | 补齐 `.env` / `.env.local`、生成随机密钥、执行 `cbf deploy` 并播种系统默认配置 |
| `pnpm cloudbase:build` / `cloudbase:verify` / `cloudbase:deploy` | 云函数构建、产物自检与部署（日常部署只用 `cloudbase:deploy`） |

### 5.2 Vite 配置

`apps/vite.config.ts` 是唯一构建配置，`root` 指向 `apps/`，`envDir` 指向项目根，使用 `loadEnv(mode, rootDir, '')` 读取根目录 `.env`，非 `VITE_` 前缀的 `CLOUDBASE_ENV_ID` 通过 `define` 注入前端。插件为 `@vitejs/plugin-react` 与 `@tailwindcss/vite`；`build.target` 为 `baseline-widely-available`，`outDir` 为项目根 `dist/`。

别名以根 `tsconfig.base.json` 的 `paths` 为单一来源，Vite 配置以正则边界声明，避免相似前缀误映射：

| 别名 | 目标 |
|---|---|
| `@apps/*` | `apps/src/*` |
| `@packages/*` | `packages/*` |
| `@components/*` | `packages/shadcn/*` |
| `@modules/*` | `modules/*` |

本地开发时 `server.proxy` 将 `/api` 代理到 `VITE_API_URL` 或 `https://{CLOUDBASE_ENV_ID}.service.tcloudbase.com`（`changeOrigin: true`），并去掉 `/api` 前缀以命中网关的 `/auth`、`/options`、`/content` 路由；两者均未配置时不设代理，仅告警不阻断启动。

### 5.3 请求与响应

- `API_BASE_URL` 由 `VITE_API_URL` 与 `VITE_API_BASE` 生成；留空时使用同源 `/api`。
- `request` / `requestBlob` 使用原生 fetch，经 `getAuthHeaders` 附加 CloudBase Auth `Authorization: Bearer <access_token>`。
- 响应统一解包：采用 V4 四字段包络 `{code, message, result, requestId}`，`result` 键存在即成功并返回其值（含 `null`），失败抛出携带字符串错误码的 `ApiBizError`。
- `createApiClient()` 支持按 `requestId` 取消同 ID 的在途请求。

---

## 6. 环境变量与初始化

复制根目录 `.env.example` 为 `.env`：

| 变量 | 必填 | 说明 |
|---|---|---|
| `CLOUDBASE_ENV_ID` | 是 | CloudBase 环境 ID，构建时注入前端 |
| `VITE_PUBLISHABLE_KEY` | 是（认证场景） | Web SDK publishable key（公开凭证），配置在 `.env.local`，避免提交真实值 |
| `CLOUDBASE_APIKEY` | 是（云函数部署） | 服务端 API Key（`service_role`），供 `cbf build`、auth 网关/文档库/PG RPC 使用，禁止暴露前端 |
| `VITE_API_BASE` | 否 | 网关路径前缀，默认 `/api` |
| `VITE_API_URL` | 否 | 跨域部署时的完整网关域名 |
| `VITE_FILE_DOMAIN` | 否 | 云存储文件访问域名 |
| `MEDIA_STORAGE_BUCKET` | 否 | 云存储桶名，前后端共用，留空默认 `cbos` |

`.env` 与 `.env.*` 已忽略，仅模板入库；不要在前端代码中写入任何密钥。

### 6.1 数据库与云函数初始化

本项目不使用本地 PostgreSQL TCP 直连，不提供数据库直连脚本；PostgreSQL 结构与种子统一通过 CloudBase MCP `managePgDatabase` 或控制台应用。基座 schema 默认 `cbos`，由 `PG_SCHEMA` 控制（`scripts/pg-schema.ts` 的 `resolvePgSchema` 校验并渲染 SQL）；业务模块 schema 在 `modules/<group>/module.ts` 中声明，留空回退 `PG_SCHEMA`（`resolveModulePgSchema`，优先级小模块 > 大模块 > `PG_SCHEMA` > `cbos`）。`packages/database/schema/` 存放全新建库最终态 SQL（表、RLS、RPC、触发器，以默认名 `cbos` 落盘），`packages/database/migrations/` 只存放增量更新，`packages/database/seeds/` 存放种子；增量迁移按文件名升序执行，种子文件幂等可重复执行。新增或修改 `packages/database/migrations/` 迁移文件内容时，须同时更新 `packages/database/schema/` 与 `packages/database/seeds/` 中的对应最终态内容，保证三者保持最新版本一致且全新建库与增量升级后的数据库状态一致。云函数通过 `CLOUDBASE_APIKEY` 经网关 RPC 访问 PostgreSQL；迁移执行后确认删除 MCP 可能自动生成的根 `cloudbase/` 目录。

一键初始化：

```bash
pnpm run cloudbase:init
```

- 以根 `.env.example` 为模板补齐 `.env`（不覆盖已有值），自动生成随机密钥（`OPTIONS_ENCRYPTION_KEY`、`OPTIONS_ADMIN_KEY`、`CLOUDBASE_MASTER_KEY` 等），并建立/补齐 `.env.local` 的 `VITE_PUBLISHABLE_KEY` 占位。
- 校验 `CLOUDBASE_ENV_ID`、`CLOUDBASE_APIKEY`、`VITE_PUBLISHABLE_KEY` 与随机密钥是否齐全；缺失时列出获取方式后退出，不执行云端写入。
- 校验通过后执行一次 `cbf deploy` 完成消费端云函数构建与部署；数据库迁移需另行通过 CloudBase MCP 应用。
- 部署完成后以 `OPTIONS_ADMIN_KEY` Bearer 调用 `POST /options/internal/seed`，向 PostgreSQL `cbos.system_config` 幂等播种 21 项系统预设（含 `defaultValue` 与 `candidates`），已存在键跳过不覆盖；模块 `module.ts` 的 `options` 仅作为管理页可添加项目录，不参与播种。
- 安全域名、登录方式与 publishable key 属于 CloudBase 平台配置，通过 CloudBase MCP 或控制台完成；`.env` 与 `.env.local` 已被 `.gitignore` 忽略，禁止提交真实值。

日常云函数部署直接使用 `pnpm run cloudbase:deploy`（支持 `--only` / `--force` / `--all`）；`pnpm run cloudbase:init` 用于首次初始化或补齐环境配置并同步系统默认参数。

---

## 7. 扩展方式

1. 新增内置页面：在 `apps/src/pages/<Feature>/index.tsx` 实现页面，并在 `apps/src/register/router.ts` 的 `BUILTIN_ROUTES` 追加路径、标题、权限码与懒加载导入。
2. 新增自定义页面：按 §4.1 在 `modules/<group>/<name>/pages/` 下创建 `XXXPage.tsx` 与同前缀 `XXX.page.ts`，路由自动生成。
3. 新增自定义模块：在对应大模块 `modules/<group>/module.ts` 的 `modules` 数组追加小模块条目，声明分组、补充路由、小部件与可添加配置项目录 `options`（详见 §4.1），小模块目录按 `modules/<group>/<name>/pages/` 放置页面，在 `/options` 管理页按分类与配置项二级下拉添加配置值。
4. 启停自定义模块：在 `cloudbaseone.config.ts` 的 `enabledModules` 填入模块名（仅作用于自定义模块，不影响内置页）；留空则加载全部。
5. 新增小部件：实现符合 `DashboardWidget` 契约的组件，加入模块的 `widgets` 声明。
6. 新增服务：在 `apps/src/services/` 实现并从 `index.ts` 导出，统一使用 `@apps/utils` 的请求工具。
7. 新增 hook：放在 `apps/src/hooks/` 并从 `index.ts` 导出，客户端 hook 保留 `'use client'` 指令。

---

## 8. 验证命令

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```
