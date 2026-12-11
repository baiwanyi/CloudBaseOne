# apps 框架底座说明

> 适用对象：在 `apps/` 上开发业务模块的前端工程师。
> 本文描述当前已落地的代码，不描述规划中的 core / extensions 分层。

## 1. 目录职责

| 路径 | 职责 |
|---|---|
| `apps/index.html` | 应用 HTML 壳，挂载 `#root` 并加载 `src/main.tsx` |
| `apps/vite.config.ts` | 唯一构建配置：别名、环境变量注入、`/api` 代理与产物目录 |
| `apps/register.ts` | 应用注册入口：显式声明路由与小部件 |
| `apps/src/main.tsx` | 启动入口：解析配置、构建路由、挂载 Provider |
| `apps/src/register/` | 注册运行时：契约转路由、Provider 与读取 Hook |
| `apps/src/cloudbase/` | SDK 初始化、认证 hooks、网关地址与就绪状态 |
| `apps/src/hooks/` | 通用前端 hooks：防抖、表格、分页、主题、i18n 等 |
| `apps/src/services/` | 基础服务：认证登录、会话探测与退出 |
| `apps/src/types/` | 公共类型：注册契约、仪表盘、主题与表单 |
| `apps/src/utils/` | 请求工具、响应解包、缓存实例、CSRF 存储与常量 |
| `apps/src/pages/Dashboard/` | 框架默认页面，展示已注册的小部件 |
| `apps/public/locales/` | 中英文词条字典，供 `useTranslation` 懒加载 |

## 2. 启动链路

```text
apps/src/main.tsx
  → resolveCloudBaseConfig()       读取 CLOUDBASE_ENV_ID
  → buildAppRouter(appRegister)    契约转 React Router 路由器
  → CloudBaseAppProvider           初始化 SDK
  → BuildAppRegister               注入已注册小部件
  → QueryClientProvider            注入请求缓存
  → RouterProvider                 渲染路由
```

未配置 `CLOUDBASE_ENV_ID` 时框架页面仍可渲染，`useCloudBaseReady()` 返回未就绪状态；需要 CloudBase 能力的组件应先判断就绪状态。需要强制校验配置时，调用 `resolveCloudBaseConfig()`。

## 2.1 后台布局与鉴权

| 路径 | 职责 |
|---|---|
| `apps/src/layouts/AppLayout.tsx` | 后台外壳：侧边栏、顶栏与 `Outlet` 内容区 |
| `apps/src/layouts/AppSidebar.tsx` | 按注册分组渲染菜单，当前阶段不按权限过滤 |
| `apps/src/layouts/AppHeader.tsx` | 模块标识，当前阶段不读取用户状态 |
| `apps/src/layouts/menu.ts` | 从注册路由与 `menuGroups` 构建菜单分组 |
| `apps/src/auth/session.ts` | 会话缓存工具，当前阶段不参与启动链路 |
| `apps/src/auth/guards.ts` | 守卫挂载点，当前为直通实现 |
| `apps/src/pages/Auth/Login.tsx` | 登录页保留但当前不作为进入后台的必经路径 |
| `apps/src/pages/Errors/` | 403 与 404 页面 |

路由结构：`/login` 独立渲染；`/` 挂载 `AppLayout` 并作为子路由容器；未匹配路径落到 404。当前阶段 `authLoader` 与 `permissionLoader` 直接放行，所有注册菜单均显示，不需要后端会话。

后续恢复认证时，需恢复 `guards.ts` 中的会话探测与权限校验，并由后端提供 `/auth/session`、`/auth/cloudbase/login`、`/auth/logout` 接口。

## 3. 注册契约

业务模块通过 `apps/register.ts` 显式接入，不自动扫描目录：

```ts
export const appRegister: AppRegister = {
    frontend: {
        routes: [
            {
                path: '/example',
                title: '示例',
                component: () => import('@apps/pages/Example'),
            },
        ],
        dashboard: { widgets: [] },
    },
}
```

`buildAppRouter` 将 `routes` 转为懒加载路由；`BuildAppRegister` 将 `dashboard.widgets` 注入 `useAppRegister`。移除注册项即下线对应能力。

## 4. CloudBase 与请求

- `readCloudBaseConfig()` 从 `import.meta.env.CLOUDBASE_ENV_ID` 读取环境 ID，未配置返回 `null`；`resolveCloudBaseConfig()` 在未配置时抛出明确错误。
- Vite 配置用 `loadEnv(mode, rootDir, '')` 读取根目录 `.env`，非 `VITE_` 前缀的 `CLOUDBASE_ENV_ID` 才会被注入前端。
- `API_BASE_URL` 由 `VITE_API_URL` 与 `VITE_API_BASE` 生成；留空时使用同源 `/api`。
- 本地开发时 `apps/vite.config.ts` 把 `/api` 代理到 `https://{CLOUDBASE_ENV_ID}.service.tcloudbase.com`。
- `request` / `requestBlob` 使用原生 fetch，携带 HttpOnly Cookie，并为写操作附加 `X-CSRF-Token`。
- 响应统一解包：业务码为 0 返回 `data`，非零抛出 `ApiBizError`。
- `createApiClient()` 支持按 `requestId` 取消同 ID 的在途请求。

## 5. 环境变量

复制根目录 `.env.example` 为 `.env`：

| 变量 | 必填 | 说明 |
|---|---|---|
| `CLOUDBASE_ENV_ID` | 是 | CloudBase 环境 ID，构建时注入前端 |
| `VITE_API_BASE` | 否 | 网关路径前缀，默认 `/api` |
| `VITE_API_URL` | 否 | 跨域部署时的完整网关域名 |
| `VITE_FILE_DOMAIN` | 否 | 云存储文件访问域名 |

`.env` 与 `.env.*` 已忽略，仅模板入库；不要在前端代码中写入任何密钥。

## 6. 扩展方式

1. 新增页面：在 `apps/src/pages/` 下创建组件，并在 `apps/register.ts` 注册路由。
2. 新增小部件：实现符合 `DashboardWidget` 契约的组件，加入 `frontend.dashboard.widgets`。
3. 新增服务：在 `apps/src/services/` 实现并从 `index.ts` 导出，统一使用 `@apps/utils` 的请求工具。
4. 新增 hook：放在 `apps/src/hooks/` 并从 `index.ts` 导出，客户端 hook 保留 `'use client'` 指令。

## 7. 本次未纳入

业务页面（用户、角色、文件、消息、公告、系统设置）、对应业务服务与 `useSanitize` 未迁移；`useSanitize` 依赖的 `dompurify` 尚未加入项目依赖，需要时再显式引入。

## 8. 验证命令

```bash
pnpm typecheck
pnpm lint
pnpm build
```
