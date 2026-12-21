# 项目结构方案

> 版本：0.1（方案稿，待评审）
> 日期：2026-12-09
> 定位：CloudBase One 是脚手架；框架代码与二次开发代码在同一项目内分层隔离，不使用「仓库端 / 消费端」的双仓形态。
> 当前状态：框架底座已落地于 `apps/` 与 `packages/`；本文的 `core/` / `extensions/` 分层仍为目标方案，当前实现以《apps 框架底座说明》为准。

---

## 1. 定位

`CloudBase One` 作为脚手架（scaffold）生成一个完整项目。项目内分两层：

- **框架层**（`core/`）：脚手架产物，统一维护、可整体升级，业务方不直接修改。
- **扩展层**（`extensions/`、`content/`、`config/`）：二次开发唯一入口，升级时不被覆盖。

这与 WordPress 的「core + wp-content + wp-config」同构，目标是把「哪些代码会被升级覆盖」「哪些代码属于项目」变成目录边界，而不是靠约定。

---

## 2. 与 WordPress 的对照

| WordPress | 本项目 | 职责 |
|---|---|---|
| WordPress core | `core/` | 路由运行时、注册机制、布局与组件、站点壳、CLI |
| `wp-content/plugins` | `extensions/modules/` | 功能模块：注册路由、菜单、动作、后端调用 |
| `wp-content/themes` | `extensions/themes/` | 站点布局与页面模板，按站点可切换 |
| `wp-content/uploads` | `content/media/` | 媒体与静态内容 |
| 文章与页面数据 | `content/` | Markdown / JSON 内容，构建期读取 |
| `wp-config.php` | `apps/src/config/cloudbaseone.config.ts` + `config/.env` | 站点、启用模块、主题、环境变量 |
| 插件启用列表 | `apps/src/config/cloudbaseone.config.ts` 的 `modules` | 显式启停，不做隐式自动加载 |
| WordPress 升级 | `cloudbaseone update` | 覆盖 `core/`，保留扩展层 |

---

## 3. 目录结构

```
my-project/
├─ core/                                 # 框架（脚手架产物，只读）
│  ├─ version.json                       # 框架版本与文件哈希清单
│  ├─ apps/
│  │  ├─ admin/                          # 后台站点壳：index.html、src/main.tsx
│  │  └─ website/                        # 官网站点壳：index.html、src/main.tsx、entry-prerender.tsx
│  ├─ packages/
│  │  ├─ register/                       # defineModule / registerModules / buildAppRouter / buildMenuGroups
│  │  ├─ runtime/                        # Provider、hooks、会话与权限
│  │  └─ components/                     # 布局、UI 组件、globals.css
│  └─ cli/                               # cloudbaseone init / update / dev / build
├─ extensions/                           # 二次开发（升级不覆盖）
│  ├─ modules/
│  │  └─ merchant/
│  │     ├─ module.ts                    # 模块声明：路由、菜单分组、动作
│  │     └─ pages/                       # 模块页面组件
│  └─ themes/
│     └─ default/
│        ├─ theme.ts                     # 主题声明：站点、布局、插槽
│        └─ pages/                       # 站点页面模板
├─ content/                              # 内容数据（Markdown / JSON / 媒体）
├─ apps/src/config/
│  ├─ cloudbaseone.config.ts                # 站点、启用模块、主题
│  └─ types.ts                           # 站点配置类型
├─ public/                               # 静态资源：favicon、robots 等
├─ package.json                          # 唯一一份 vite 与依赖声明
├─ tsconfig.json
├─ eslint.config.mjs
├─ vite.config.ts                        # admin 站点
└─ vite.website.config.ts                # website 站点（含 SSG）
```

---

## 4. 分层规则

| 层 | 可修改 | 升级行为 | 说明 |
|---|---|---|---|
| `core/` | 否 | 整体覆盖 | 需要改框架行为时，用模块或主题的扩展点，不直接改 core |
| `extensions/` | 是 | 保留 | 路由、页面、菜单、业务逻辑全部在此 |
| `content/` | 是 | 保留 | 内容与媒体，增量导入不覆盖手工编辑 |
| `config/` | 是 | 保留并校验 | 框架升级时只做字段兼容检查，不重写 |
| 根工具文件 | 是 | 合并提示 | `package.json`、`tsconfig.json`、vite 配置冲突时给差异提示，不静默覆盖 |

**依赖方向**：`extensions/` 与 `content/` 可以引用 `core/`，`core/` 不得引用 `extensions/`。框架对扩展的唯一接触面是注册契约（第 6 节），由 `core/apps/*/src/main.tsx` 在启动期解析扩展。

---

## 5. 别名

```
@core/*      → core/packages/*
@apps/*      → core/apps/*
@ext/*       → extensions/*
@content/*   → content/*
```

`@ext` 是扩展层唯一入口前缀，模块与主题内部一律用 `@ext/modules/...`、`@ext/themes/...` 互相引用，禁止相对路径跨模块跳转（模块之间不直接 import，通过注册的动作与 Hook 通信）。

别名以根 `tsconfig.json` 的 `paths` 为单一来源，vite 配置从 `tsconfig.json` 读取生成 `resolve.alias`，不手工维护第二份。

---

## 6. 注册契约

### 6.1 模块（等价插件）

```ts
// extensions/modules/merchant/module.ts
import { defineModule } from '@core/register'

export default defineModule({
    name: 'merchant',
    group: { key: 'merchant', title: '商户', order: 40 },
    routes: [
        {
            path: '/merchant/list',
            title: '商户列表',
            component: () => import('@ext/modules/merchant/pages/List'),
            menuOrder: 10,
            permission: 'merchant:read',
        },
        {
            path: '/merchant/settings',
            title: '商户设置',
            component: () => import('@ext/modules/merchant/pages/Settings'),
            menuOrder: 20,
            permission: 'merchant:update',
            isMenu: false,
        },
    ],
})
```

### 6.2 启用清单

```ts
// apps/src/config/cloudbaseone.config.ts
export default {
    sites: {
        admin: { title: '管理后台' },
        website: { title: '官方网站', ssg: true },
    },
    modules: ['merchant', 'cms'],
    theme: 'default',
}
```

模块页面由 `extensions/modules/*/pages/` 构建期自动扫描生成路由，模块声明由 `defineModule` 自描述；`modules` 列表用于启停白名单，留空即加载全部，填写后仅加载列出的模块（页面与声明同步过滤）。

### 6.3 主题（等价主题）

```ts
// extensions/themes/default/theme.ts
import { defineTheme } from '@core/register'

export default defineTheme({
    name: 'default',
    sites: ['website'],
    layout: () => import('@ext/themes/default/pages/Layout'),
})
```

### 6.4 启动链路

```
core/apps/admin/src/main.tsx
  → 读取 apps/src/config/cloudbaseone.config.ts（CLI 注入或构建期读取）
  → 按 modules 顺序动态 import 各 module.ts
  → registerModules([...])        // 路由、菜单分组、动作统一注册，Set 去重防 HMR 重复
  → buildAppRouter(register)      // FrontendRoute[] → RouteObject[]，权限挂 loader
  → 挂载 RouterProvider
```

三条不可改写规则：

1. **菜单数据源**：路由仍由模块声明，侧边栏菜单统一从 `cms.posts(post_type='menu')` 读取；菜单项、分组标题与排序在菜单管理页维护，不再从 `routes[].group` 推导。
2. **幂等注册**：`registerModules` 用集合去重，HMR 重载不会让路由翻倍。
3. **显式启用**：`config.modules` 决定加载集合，空数组即不加载任何业务模块。

---

## 7. 内容

`content/` 存放结构化内容，构建期读取，不在运行时请求：

```
content/
├─ pages/          # 页面内容（Markdown + frontmatter）
├─ posts/          # 文章
├─ data/           # 站点配置、导航、SEO 等 JSON
└─ media/          # 图片与附件
```

约束：

- 内容文件按 `kind + slug` 定位，`website` 的预渲染路径由内容清单生成。
- 导入与更新使用 `createOnly` 语义，已存在的内容不覆盖（后台手工编辑的优先）。
- 媒体按 checksum 去重。

---

## 8. 脚手架与升级

| 命令 | 行为 |
|---|---|
| `cloudbaseone init <dir>` | 生成 `core/`、`extensions/`、`content/`、`config/` 与根工具文件 |
| `cloudbaseone update` | 比对 `core/version.json`，覆盖 `core/`；根工具文件冲突时给差异提示 |
| `cloudbaseone doctor` | 校验依赖版本、模块存在性、别名与 tsconfig 一致性 |

升级安全的前提是 `core/version.json` 记录每个框架文件的哈希：本地被改动过的 core 文件在升级前被列出，由人决定是否保留——不静默覆盖，也不静默跳过。

---

## 9. 与构建的关系

vite 只装在**项目根**（唯一一份），站点构建与调试命令也在项目根执行。站点壳位于 `core/apps/<site>`，页面与模块位于 `extensions/`，Tailwind 的扫描范围必须同时覆盖两者。

具体命令、别名生成、Tailwind 扫描与 SSG 实现见《构建与运行方案》。
