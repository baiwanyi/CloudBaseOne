# apps 框架底座说明

> 适用对象：在 `apps/` 上开发业务模块的前端工程师。
> 本文描述当前已落地的代码，不描述规划中的 core / extensions 分层。

## 1. 目录职责

| 路径 | 职责 |
|---|---|
| `apps/index.html` | 应用 HTML 壳，挂载 `#root` 并加载 `src/main.tsx` |
| `apps/vite.config.ts` | 唯一构建配置：别名、环境变量注入、`/api` 代理与产物目录 |
| `apps/src/main.tsx` | 启动入口：聚合扩展注册、构建路由、挂载 Provider |
| `apps/src/register/` | 注册运行时：契约转路由、Provider 与读取 Hook |
| `packages/register/` | 约定式注册基础设施：页面扫描、模块声明与聚合 |
| `extensions/modules/*/` | 扩展层模块：页面、元数据与模块声明 |
| `apps/src/config/cloudbaseone.config.ts` | 站点配置：扩展模块启停列表 |
| `apps/src/cloudbase/` | SDK 初始化、认证 hooks、网关地址与就绪状态 |
| `apps/src/hooks/` | 通用前端 hooks：防抖、表格、分页、主题、i18n 等 |
| `apps/src/services/` | 基础服务：认证登录、会话探测、系统配置与内容读取 |
| `apps/src/types/` | 公共类型：注册契约、仪表盘、主题与表单 |
| `apps/src/utils/` | 请求工具、响应解包、缓存实例、CSRF 存储与常量 |
| `extensions/modules/dashboard/pages/` | 框架默认页面，展示已注册的小部件 |
| `extensions/modules/content/` | 内容管理页：文章/页面的列表、编辑、发布与删除 |
| `extensions/modules/options/` | 系统配置管理页 |
| `cloudfunctions/content/` | 内容云函数：公开读取与后台管理，经 PG RPC 访问 cms 内容域 |
| `apps/public/locales/` | 中英文词条字典，供 `useTranslation` 懒加载 |

## 2. 启动链路

```text
apps/src/main.tsx
  → readCloudBaseConfig()          读取 CLOUDBASE_ENV_ID
  → buildAggregatedRegister()      扫描 extensions 页面与模块，按配置启停
  → buildAppRouter(appRegister)    契约转 React Router 路由器
  → CloudBaseAppProvider           初始化 SDK
  → BuildAppRegister               注入路由、菜单与小部件
  → QueryClientProvider            注入请求缓存
  → RouterProvider                 渲染路由
```

未配置 `CLOUDBASE_ENV_ID` 时框架页面仍可渲染，`useCloudBaseReady()` 返回未就绪状态；需要 CloudBase 能力的组件应先判断就绪状态。需要强制校验配置时，调用 `resolveCloudBaseConfig()`。

## 2.1 后台布局与鉴权

| 路径 | 职责 |
|---|---|
| `apps/src/layouts/AppLayout.tsx` | 后台外壳：侧边栏、顶栏与 `Outlet` 内容区 |
| `apps/src/layouts/AppSidebar.tsx` | 按注册分组渲染菜单，并按会话权限码过滤菜单项 |
| `apps/src/layouts/AppHeader.tsx` | 顶栏：侧栏开关、主题/语言切换与用户菜单，读取会话用户状态 |
| `apps/src/layouts/menu.ts` | 从注册路由与 `menuGroups` 构建菜单分组 |
| `apps/src/auth/session.ts` | 会话缓存工具：仅存白名单用户字段与权限键 |
| `apps/src/auth/guards.logic.ts` | 守卫判定纯逻辑：认证优先、权限码/通配符匹配 |
| `apps/src/auth/guards.ts` | 路由守卫：探测会话，未登录跳登录页、越权跳 403 |
| `apps/src/pages/Auth/Login.tsx` | 登录页：密码登录与 OAuth 跳转，成功后换票写会话 |
| `apps/src/pages/Errors/` | 403 与 404 页面 |

路由结构：`/auth/login` 独立渲染；`/` 挂载 `AppLayout` 并作为子路由容器；未匹配路径落到 404。`authLoader` 探测会话，未认证重定向到登录页并带站内 `redirect_to`；`permissionLoader` 校验权限码，不足跳 403。401 时请求层探测会话并幂等重试一次。

认证后端位于 `cloudfunctions/auth/`（换票、会话探测、登出、失败上报、验签与封禁）；用户资料与权限来自 PostgreSQL `cms.users`/`cms.roles`/`cms.permissions`（迁移见 `database/migrations/`），会话与封禁存文档库。接口契约见 `packages/contracts/`，完整方案见 `docs/auth-module.md`，安全自检见 `docs/auth-security-checklist.md`。

## 3. 注册契约

业务模块放在 `extensions/modules/<name>/`，由框架构建期自动扫描，无需登记路由：

```text
extensions/modules/merchant/
├─ module.ts                # defineModule 声明分组、补充路由与小部件
└─ pages/
   ├─ index.tsx             # → /merchant
   ├─ index.page.ts         # 页面元数据：标题、分组、权限、排序
   └─ [id]/index.tsx        # → /merchant/:id
```

约定规则：

- `pages/**/index.tsx` 映射为路由，目录名即路径段，`[param]` 目录映射为动态段；
- 每个页面必须有同名 `.page.ts` 元数据文件，缺失会在启动期抛错；
- 元数据可用 `path` 覆盖推导路径（首页即 `path: '/'`）；
- `module.ts` 的 `name` 必须唯一，`apps/src/config/cloudbaseone.config.ts` 的 `enabledModules` 为空时加载全部，否则按名称白名单过滤页面与模块声明。

`buildAppRouter` 将聚合后的 `routes` 转为懒加载路由；`BuildAppRegister` 注入菜单与小部件。移除模块目录或从启用列表剔除即下线对应能力。

## 4. CloudBase 与请求

- `readCloudBaseConfig()` 从 `import.meta.env.CLOUDBASE_ENV_ID` 读取环境 ID（未配置返回 `null`），并从 `import.meta.env.VITE_PUBLISHABLE_KEY` 读取 SDK publishable key（`accessKey`）；`resolveCloudBaseConfig()` 在未配置时抛出明确错误。
- Vite 配置用 `loadEnv(mode, rootDir, '')` 读取根目录 `.env`，非 `VITE_` 前缀的 `CLOUDBASE_ENV_ID` 才会被注入前端。
- `API_BASE_URL` 由 `VITE_API_URL` 与 `VITE_API_BASE` 生成；留空时使用同源 `/api`。
- 本地开发时 `apps/vite.config.ts` 把 `/api` 代理到 `https://{CLOUDBASE_ENV_ID}.service.tcloudbase.com`，并去掉 `/api` 前缀后命中网关的 `/auth`、`/options` 等函数路由。
- `request` / `requestBlob` 使用原生 fetch，携带 HttpOnly Cookie，并为写操作附加 `X-CSRF-Token`。
- 响应统一解包：业务码为 0 返回 `data`，非零抛出 `ApiBizError`。
- `createApiClient()` 支持按 `requestId` 取消同 ID 的在途请求。

## 5. 环境变量

复制根目录 `.env.example` 为 `.env`：

| 变量 | 必填 | 说明 |
|---|---|---|
| `CLOUDBASE_ENV_ID` | 是 | CloudBase 环境 ID，构建时注入前端 |
| `VITE_PUBLISHABLE_KEY` | 是（认证场景） | Web SDK publishable key（公开凭证），配置在 `.env.local`，避免提交真实值 |
| `CLOUDBASE_APIKEY` | 是（云函数部署） | 服务端 API Key（`service_role`），供 `cbf build`、auth 网关/文档库/PG RPC 使用，禁止暴露前端 |
| `VITE_API_BASE` | 否 | 网关路径前缀，默认 `/api` |
| `VITE_API_URL` | 否 | 跨域部署时的完整网关域名 |
| `VITE_FILE_DOMAIN` | 否 | 云存储文件访问域名 |
| `PG_DSN` | 否（仅 `pnpm db:*` 本地直连脚本；auth 云函数不依赖） | PostgreSQL 连接串；共享 PG 无 TCP 连接串时 auth 改用 API Key + RPC |
| `PG_SSL_CA` | 否 | PostgreSQL TLS 根证书 PEM |

`.env` 与 `.env.*` 已忽略，仅模板入库；不要在前端代码中写入任何密钥。

## 5.1 数据库新建与同步

PostgreSQL 的结构与种子通过命令行执行（`scripts/db.ts`，Node 原生运行 TS）：

```bash
pnpm db:create   # 新建 schema/表并写入种子（首次初始化）
pnpm db:sync     # 应用未执行的迁移并幂等刷新种子（日常同步）
```

- 连接串读取根 `.env` 的 `PG_DSN`，TLS 证书读取 `PG_SSL_CA`（选填）；个人版共享 PG 不暴露 TCP 连接串，结构初始化改由 CloudBase MCP `managePgDatabase(action="applyMigration")` 应用 `database/migrations/`，auth 云函数通过 API Key + RPC（0002/0003）访问 `cms` 表。
- 迁移文件在 `database/migrations/`，按文件名升序执行并在事务内写入 `cms.schema_migrations`；种子文件在 `database/seeds/`，幂等可重复执行。

### 认证链路一键初始化

```bash
pnpm run cloudbase:init
```

- 以根 `.env.example` 为模板补齐 `.env`（不覆盖已有值），自动生成空的随机密钥（`AUTH_SESSION_KEY`、`CSRF_TOKEN_SECRET`、`OPTIONS_ENCRYPTION_KEY`、`OPTIONS_ADMIN_KEY`、`CLOUDBASE_MASTER_KEY` 等），并建立/补齐 `.env.local` 的 `VITE_PUBLISHABLE_KEY` 占位。
- 校验 `CLOUDBASE_ENV_ID`、`CLOUDBASE_APIKEY`、`VITE_PUBLISHABLE_KEY` 与随机密钥是否齐全；缺失时列出获取方式后退出，不执行云端写入。
- 校验通过后依次执行构建、自检与部署 `auth`（若配置了 `PG_DSN` 会先执行 `scripts/db.ts create`；当前共享 PG 无 TCP 连接串时自动跳过本地建表，需通过 CloudBase MCP 应用迁移）。
- 安全域名、登录方式与 publishable key 属于 CloudBase 平台配置，通过 CloudBase MCP 或控制台完成；`.env` 与 `.env.local` 已被 `.gitignore` 忽略，禁止提交真实值。

## 6. 扩展方式

1. 新增页面：在 `extensions/modules/<name>/pages/` 下创建 `index.tsx` 与同名 `.page.ts`，路由自动生成。
2. 新增模块：创建 `extensions/modules/<name>/module.ts`，用 `defineModule` 声明分组、补充路由与小部件。
3. 启停模块：在 `apps/src/config/cloudbaseone.config.ts` 的 `enabledModules` 填入模块名；留空则加载全部。
4. 新增小部件：实现符合 `DashboardWidget` 契约的组件，加入模块的 `widgets` 声明。
5. 新增服务：在 `apps/src/services/` 实现并从 `index.ts` 导出，统一使用 `@apps/utils` 的请求工具。
6. 新增 hook：放在 `apps/src/hooks/` 并从 `index.ts` 导出，客户端 hook 保留 `'use client'` 指令。

## 7. 本次未纳入

业务页面（用户、角色、文件、消息、公告、系统设置）、对应业务服务与 `useSanitize` 未迁移；`useSanitize` 依赖的 `dompurify` 尚未加入项目依赖，需要时再显式引入。

## 8. 验证命令

```bash
pnpm typecheck
pnpm lint
pnpm build
```
