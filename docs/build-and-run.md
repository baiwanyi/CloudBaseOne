# 构建与运行方案

> 版本：0.2（方案稿，待评审）
> 日期：2026-12-09
> 范围：vite 归属、双站点调试与构建命令、别名与 Tailwind 扫描、SSG 实现
> 结构调整见《项目结构方案》：框架在 `core/`，二次开发在 `extensions/`，同一项目内分层，不设双仓形态。
> 当前状态：应用使用 `apps/vite.config.ts` 作为唯一构建配置，`pnpm dev` / `pnpm build` / `pnpm preview` 已可用；双站点与 SSG 仍为规划。

---

## 1. 需求约束

| 编号 | 约束 | 含义 |
|---|---|---|
| R1 | vite 只声明一次 | 项目根唯一声明，`core/`、`extensions/` 均不声明 |
| R2 | 调试与构建命令在项目根执行 | 脚手架仓库只发布代码，不承担站点运行 |
| R3 | vitest 保留在测试侧 | 脚手架仓库与项目各自的单测不依赖站点构建链 |
| R4 | 站点壳不复制到扩展层 | `index.html` 与入口留在 `core/apps/<site>` |
| R5 | 路由与菜单由扩展层注册 | `extensions/modules/*/module.ts` + `apps/src/config/cloudbaseone.config.ts` |

---

## 2. vite 的归属

vite 装在被脚手架生成的项目根，只此一份：

```json
// my-project/package.json
"devDependencies": {
    "@tailwindcss/vite": "^4",
    "@vitejs/plugin-react": "^6",
    "vite": "^8",
    "typescript": "...",
    "vitest": "^5"
}
```

| 位置 | vite | 说明 |
|---|---|---|
| 项目根 | 声明 | 唯一声明点，版本锁定在此 |
| `core/` | 不声明 | 框架只提供源码与配置片段 |
| `extensions/` | 不声明 | 模块与主题不引入构建工具 |
| 脚手架源仓库 | 不声明 | 只保留 vitest 与静态检查工具 |

`core/` 需要用到 vite 类型（如 SSG 插件）时，通过 `import type { Plugin } from 'vite'`，由项目根的 vite 解析，不在 `core/package.json` 写依赖。

---

## 3. 站点与命令

| 站点 | root | 构建形态 | 产物 |
|---|---|---|---|
| admin | `core/apps/admin` | SPA | `dist/admin` |
| website | `core/apps/website` | SPA + SSG | `dist/website` |

```json
// my-project/package.json
"scripts": {
    "dev:admin": "vite --config vite.config.ts",
    "dev:website": "vite --config vite.website.config.ts",
    "build:admin": "vite build --config vite.config.ts --outDir dist/admin",
    "build:website": "vite build --config vite.website.config.ts --outDir dist/website",
    "preview:admin": "vite preview --config vite.config.ts --outDir dist/admin",
    "preview:website": "vite preview --config vite.website.config.ts --outDir dist/website",
    "test": "vitest run",
    "lint": "eslint .",
    "typecheck": "tsc --noEmit"
}
```

两个站点各占一个端口（admin 5173、website 5174），`strictPort: true`，并行启动互不干扰。不提供裸 `dev` 命令，避免暴露的入口与预期不一致。

---

## 4. vite 配置

### 4.1 公共部分

```
my-project/
├─ vite.shared.ts             # 公共：插件、别名、server、build.target
├─ vite.config.ts             # admin
└─ vite.website.config.ts     # website（含 SSG）
```

```ts
// vite.shared.ts
export function createBaseConfig(root: string) {
    return {
        root,
        envDir: process.cwd(),
        plugins: [react(), tailwindcss(), projectSource()],
        resolve: { alias: readTsconfigAliases() },
        server: { strictPort: true, port: 5173 },
        build: { target: 'baseline-widely-available' },
    }
}
```

各站点配置 `mergeConfig(createBaseConfig('core/apps/admin'), { ... })`，只写差异项。

### 4.2 root 与入口

`root` 指向 `core/apps/<site>`，其中的 `index.html` 引用 `./src/main.tsx`。项目根没有 `index.html`，因此 **root 必须显式指定**，否则 Vite 会去项目根找入口并失败。

站点标题、meta、favicon 等由 `apps/src/config/cloudbaseone.config.ts` 的 `sites[site]` 提供，通过 `transformIndexHtml` 注入，不在 core 的 HTML 里写死。

### 4.3 别名

别名以根 `tsconfig.json` 的 `paths` 为唯一来源，构建期读取并转成 `resolve.alias`：

| 别名 | 目标 |
|---|---|
| `@core/*` | `core/packages/*` |
| `@apps/*` | `core/apps/*` |
| `@ext/*` | `extensions/*` |
| `@content/*` | `content/*` |

别名项用正则边界（`^@ext$` + `^@ext(\/.*)$`），不使用字符串前缀匹配，避免 `@extras/*` 之类相似前缀被误映射。

### 4.4 Tailwind 扫描

`core/packages/components/globals.css` 写占位：

```css
@source 'virtual:cloudbaseone/project-source.css';
```

`projectSource()` 插件在 `transform` 阶段（`enforce: 'pre'`）替换为真实扫描路径：`core/apps/**`、`core/packages/**`、`extensions/**`、`content/**`。漏掉 `extensions/` 的直接后果是模块页面里的 Tailwind 类不生成，样式静默丢失。

### 4.5 后端联调

`server.proxy` 将 `/api` 代理到 CloudBase 网关，目标来自 `config/.env` 的 `CLOUDBASE_ENV_ID` 或 `VITE_API_URL`。未配置时仅告警、不阻断启动，界面可先行开发。

---

## 5. SSG（仅 website）

`vite.website.config.ts` 挂载 `ssg()` 插件，`build:website` 内完成三步：

```
1. 常规客户端构建 → dist/website
2. 构建 core/apps/website/src/entry-prerender.tsx（ssr） → 临时目录
3. 按路由清单逐条 renderToStaticMarkup，替换 <!--app-html--> / <!--app-head--> 占位
   → 写出 dist/website/<route>/index.html
```

约束：

| 约束 | 原因 |
|---|---|
| 预渲染路径可静态导入（纯数据） | 构建期要枚举全部页面 |
| 页面组件渲染期禁止访问 `window` / `document` | 服务端无 DOM |
| `index.html` 预留 `<!--app-html-->`、`<!--app-head-->` 占位 | 注入点 |
| 数据在构建期注入，不在组件内 fetch | 否则静态页只有骨架 |
| 渲染结果与客户端首屏一致 | 不一致会触发 hydration 不匹配告警 |

website 的内容路径来自 `content/pages`、`content/posts` 的清单（见《项目结构方案》第 7 节），预渲染路径由清单生成，不手工维护。

---

## 6. 升级与构建的关系

`cloudbaseone update` 覆盖 `core/` 时，会同时影响：

- `core/apps/*/src/main.tsx`（启动链路）
- `core/packages/*`（注册与组件）
- `core/packages/components/globals.css`（Tailwind 占位）

项目根的 `vite.shared.ts`、`vite.config.ts`、`vite.website.config.ts`、`tsconfig.json` 属于项目文件，升级时只做字段校验与差异提示，不覆盖。

---

## 7. 已知风险

| 风险 | 说明 | 对策 |
|---|---|---|
| 升级后启动链路变化 | `main.tsx` 由 core 提供，升级会换掉注册调用 | `version.json` 记录哈希并列出改动文件；发版说明标注破坏性变更 |
| Tailwind 扫描范围遗漏 | 新增扩展目录（如 `extensions/widgets/`）未加入扫描 | 扫描路径在 `projectSource()` 内集中定义，按目录约定而非逐个列举 |
| 别名双维护 | Vite 不读 `tsconfig.paths` | 构建期从 `tsconfig.json` 读取生成 alias，禁止手写第二份 |
| SSG 与客户端不一致 | 渲染期使用了随机值或当前时间 | 构建期固定注入时间戳，禁止在页面组件内取 `Date.now()` |
| 两个 dev server 端口冲突 | 并行启动 | `strictPort` + 固定端口，冲突时直接报错而非静默换端口 |

---

## 8. 待确认

1. 站点壳目录：`core/apps/admin`、`core/apps/website` 是否合适，还是 `core/sites/*`？
2. 站点产物目录：`dist/admin`、`dist/website` 分离，还是各自站点内 `dist`？
3. SSG 实现位置：项目根配置内挂插件，还是由 `core/cli` 提供统一命令（`cloudbaseone build website`）？
