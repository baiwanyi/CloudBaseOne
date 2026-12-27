# 模块分组组织方案（Module Groups）

| 元数据 | 值 |
| --- | --- |
| 状态 | 已实施（含后续独立变更） |
| 版本 | 20.0.0 |
| 日期 | 2026-12-27 |
| 适用范围 | `apps/`、`packages/`、`cloudfunctions/`、`templates/`、`modules/`、`cloudbaseone.config.ts`、`pnpm-workspace.yaml` |
| 事实来源 | 以当前代码实际实现为准；文档与代码冲突时在同批次内修订 |
| 需求等级 | RFC 2119：必须（MUST）、禁止（MUST NOT）、应当（SHOULD）、可以（MAY） |

---

## 目录

- [1. 概述](#1-概述)
- [2. 代码事实基线](#2-代码事实基线)
- [3. 划分标准](#3-划分标准)
- [4. 目标目录结构](#4-目标目录结构)
- [5. 选择与构建机制](#5-选择与构建机制)
- [6. 可扩展性与删除隔离验收](#6-可扩展性与删除隔离验收)
- [7. 代码索引与验证](#7-代码索引与验证)

---

## 1. 概述

### 1.1 目标

`modules/` 只放小程序、商城与外向屏使用的内容（小模块、端资产、CloudRun、SQL、契约与工具），大模块包含小模块；根级保留默认项目内容，**全部云函数留在根 `cloudfunctions/`，不迁入 `modules/`**。删除 `modules/` 整个目录后，默认 Web 项目可直接构建、部署与运行。

### 1.2 固定规则

| 规则 | 说明 |
| --- | --- |
| `miniprogram/` 不纳入本方案 | 小程序端源码是独立工程，不与系统接洽，只调用部署后的云函数；目录原位不动，不设计其内部结构 |
| 云函数留在根 `cloudfunctions/` | 全部 19 个云函数保持根 `cloudfunctions/` 目录与现有结构，不迁入 `modules/`；仅做域归类与内部整理 |
| 小程序、商城与外向屏内容统一进 `modules/` | 小模块、`CloudRun`、`display/` 外向屏、业务 SQL、业务契约与工具全部位于 `modules/` 内 |
| 外向屏单列模块 | 原 `display/` H5 与 `cloudrun/display-ws/` 常驻服务单独作为 `modules/display/` 大模块，页面与 SQL 位于 `modules/display/ws/`、`modules/display/database/`，常驻服务统一放在根 `cloudruns/display-ws/`（由 `cbf` 构建与部署），不并入小程序或商城 |
| 按现有结构约束 | 小模块保持 `guide-custom-module.md` 结构（`module.ts`、`<name>.contracts.ts`、`services/`、`database/`、`pages/`、可选 `utils.ts`）；云函数保持现有结构（`function.config.ts`、`index.ts`、`lib/`、`routes/`、`middleware/`、`package.json`、`tsconfig.json`） |
| 上传管理属默认模块 | 原 `modules/file/` 上传与文件管理能力并入 `apps/src/pages/Uploads/`，作为默认项目内置页发布，不保留独立模块目录 |
| `packages/` 仅留默认内容 | `packages/` 中属于小程序与商城的 SQL、契约、类型与工具全部迁入 `modules/`；上传管理的页面、hook、layout 与服务不放在 `packages/` |
| 固定根目录 | `cloudfunctions/`、`templates/` 在根目录；`apps/scripts/` 原位不动；`website/` 与 `apps/src/pages/Content/Sites/` 合并并移动到 `apps/src/pages/Sites/` |

### 1.3 需求等级约定

| 等级 | 含义 | 验收处理 |
| --- | --- | --- |
| 必须 / 禁止 | MUST / MUST NOT，强制约束 | 不满足即判定为不合规，不得合并 |
| 应当 | SHOULD，推荐采用 | 偏离时须在评审中说明理由 |
| 可以 | MAY，可选组织方式 | 由实现者按模块复杂度决定 |

### 1.4 术语表

| 术语 | 定义 |
| --- | --- |
| 默认项目 | 仓库根除 `modules/` 外的 Web 项目，单独存在即可构建、部署与运行 |
| 大模块 | `modules/<group>/`，对应小程序、商城或外向屏，内部平铺小模块并收纳其端资产、SQL 与共享内容 |
| 小模块 | `modules/<group>/<name>/`，含 `module.ts`，遵循 `docs/guide-custom-module.md` |
| 删除隔离 | 移除 `modules/` 后默认项目无悬空引用且全部质量门禁通过 |

---

## 2. 代码事实基线

| 项 | 当前实现 | 位置 |
| --- | --- | --- |
| 业务小模块 | 17 个模块平铺于 `modules/` 顶层，自带声明、契约、服务、页面与 `database/` | `modules/` |
| 约定式扫描 | glob 匹配 `@modules/*/pages/**/*Page.tsx`、`@modules/*/pages/**/*.page.ts`、`@modules/*/module.ts` | `packages/register/aggregate.ts:13-18` |
| 路径推导 | 正则仅匹配 `modules/<模块>/pages/` 一层结构 | `packages/register/resolve-path.ts:6-7` |
| 数据库扫描 | 扫描 `packages/database/` 与 `modules/` 一级子目录的 `database/{migrations,seeds}`，已用 `existsSync(MODULES_DIR)` 判空 | `apps/scripts/db.ts:34,73-83` |
| 云函数契约引用 | 业务云函数存在 65 处 `../../../modules/<name>/<name>.contracts` 相对引用 | `cloudfunctions/*/` |
| 根 `cloudfunctions/` | 19 个函数：底座 `auth`、`content`、`options`、`system`、`auditor` 与业务函数 14 个；`service` 入口挂载 8 组路由（`buildRoutes` 的 notify + file、cs、offline、terminal-sync、cloud-api、mini-view、notify-subscribe） | `cloudfunctions/`、`cloudfunctions/service/index.ts:50-70` |
| 云函数构建与部署 | `cbf` 只扫描根 `cloudfunctions/*`；`CLOUDBASE_FUNCTIONS` 仅控制框架包 optional 函数（`health`/`cloudbase`/`wechat`），消费端自建函数全部参与构建；`deploy` 默认部署消费端函数，`--only <fn>` 分批，`--all` 含框架内建函数 | `cloudfunctionone/scripts/build/build-functions.mjs:51-52,125-127`、`packages/cli/src/commands/pipeline.mjs:133-149` |
| 底座对 `modules/file` 的依赖 | 4 处直接引用其类型、服务与格式化函数 | `apps/src/hooks/useMediaAdmin.ts:12`、`apps/src/services/index.ts:28-29`、`apps/src/pages/Snapshots/index.tsx:19`、`apps/src/pages/Snapshots/layout/SnapshotDetailDialog.tsx:13` |
| 官网工程 | `apps/src/pages/Sites/website/` 含 `vite.config.ts`、`scripts/prerender.mjs`，直接运行预渲染脚本，无独立 `package.json` 与 workspace 条目；消费 `/content/public/*` | `apps/src/pages/Sites/website/scripts/prerender.mjs`、`apps/src/pages/Sites/website/README.md` |
| 小程序工程 | 根 `miniprogram/` 含 `package.json`（`webian-merchant-terminal`），未在 `pnpm-workspace.yaml` 声明 | `miniprogram/package.json`、`pnpm-workspace.yaml:1-17` |
| 外向屏 | H5 经 WebSocket 接收 `cloudrun/display-ws` 推送的三态，状态由 `cloudfunctions/terminal` 推送 | `display/README.md:3`、`cloudrun/display-ws/README.md:3` |
| 内置路由 | 13 条静态路由，含内容、静态站点、配置、日志、快照、用户与角色；**不含 `/media`** | `apps/src/register/router.ts:20-98` |
| `packages/` 业务内容 | `contracts/{cs,dashboard}.ts`、`permission.ts` 中业务权限码、`shared-types/{order,product,scene}.ts`、`shared-utils/amount.ts`、`database/` 中 0052 起业务迁移与 0136–0144 小程序迁移 | `packages/` |
| 根云函数对 `packages/` 的引用 | `cloudfunctions/dashboard`、`service` 引用 `contracts/dashboard.ts`、`contracts/cs.ts`；`cloudfunctions/order`、`product` 引用 `shared-types/order.ts`、`product.ts`；`cloudfunctions/inventory/marketing/member/product/scene` 引用 `shared-utils/amount.ts` | `cloudfunctions/*/`、`packages/contracts/`、`packages/shared-types/`、`packages/shared-utils/` |
| 角色权限数据种子 | 含 `role_permission` 与业务权限码的迁移文件，权限矩阵按套件组装时须同步数据库数据 | `packages/database/migrations/0051_retire_legacy_auth.sql` |
| 测试引用 | 46 个测试文件引用 `modules/` 路径 | `__tests__/` |
| 工具链配置引用 | 根 `tsconfig.json:10-20` include `modules/**`、`website/src/**`、`website/vite.config.ts`；`eslint.config.mjs:18` 忽略 `website/scripts/**`、`display/app.js` | `tsconfig.json`、`eslint.config.mjs` |
| 底座函数中的小程序路由 | 内容函数含小程序只读 RPC，认证函数含终端店员登录 | `cloudfunctions/content/routes/miniprogram.ts`、`cloudfunctions/auth/routes/terminal-login.ts` |

---

## 3. 划分标准

### 3.1 归属总表

| 作用域 | 位置 | 内容 |
| --- | --- | --- |
| 默认项目 | 仓库根 | `apps/`（含 `src/pages/Uploads/` 上传管理、`src/pages/Sites/` 静态站点与官网、`apps/scripts/`）、`packages/` 仅默认内容（底座契约/类型/工具/数据库、`http`、`fn`、`register`、`shadcn`、`components`、`blocks`）、`cloudfunctions/` 全部 19 个云函数（留在根，按第 4.3 节归类）、`templates/`、`cloudbaseone.config.ts` |
| 小程序 | `modules/miniprogram/` | 小模块 `terminal/`；`database/` 小程序 SQL；`shared/` 小程序契约与工具；小程序相关云函数留在根 `cloudfunctions/`（`terminal`、`jobs` 及 `service` 中小程序路由） |
| 外向屏 | `modules/display/` | `modules/display/ws/`（主应用站点匿名路由 `/ws/:storeId` 与内容管理分组下的轮播管理页 `/content/display/ads`）、`modules/display/database/`（闲时轮播表、RPC 与菜单种子）；常驻 WebSocket 服务在根 `cloudruns/display-ws/`，由 `cbf` 统一构建部署；轮播配置云函数留在根 `cloudfunctions/display/`，状态写入路由留在根 `cloudfunctions/service/`（`/public/display/state`） |
| 商城 | `modules/mall/` | 15 个小模块（含 `content/` 内容审核）；`database/` 商城 SQL；`shared/` 商城契约与工具；商城相关云函数留在根 `cloudfunctions/`（见第 4.3 节） |
| 独立端 | 根 `miniprogram/` | 小程序端源码，不纳入本方案组织范围，原位不动，只调用部署后的云函数 |

### 3.2 归属判据

| 序号 | 判据 | 规则 |
| --- | --- | --- |
| 1 | 删除可复用 | 小程序、商城与外向屏使用的 Web 业务内容必须位于 `modules/` 内；云函数除外（留在根 `cloudfunctions/`），被根云函数或根应用引用的契约/类型/工具不得放入 `modules/`（改为云函数侧自包含或保留根公共层）；根级默认项目不得残留对 `modules/` 的引用 |
| 2 | 业务内容按端归属 | 小程序与终端场景归 `modules/miniprogram/`；外向屏 H5 与 CloudRun 常驻服务归 `modules/display/`；交易、会员、营销、履约、商户运营归 `modules/mall/` |
| 3 | 默认能力留根 | 被 `apps/`、`packages/` 直接依赖的文件资产、内容、官网、配置、日志、身份能力归默认项目 |
| 4 | `packages/` 只留默认 | `packages/` 中属小程序或商城的 SQL、契约、类型与工具迁入 `modules/`，根 `packages/contracts/index.ts` 移除对应导出 |
| 5 | 云函数位置与归类 | 云函数不迁入 `modules/`，目录结构与 HTTP 路径不变；按第 4.3 节归类，仅允许同域内整理、拆分混合函数与删除死路由 |
| 6 | 按现有结构约束 | 小模块内部沿用 `guide-custom-module.md`；大模块级新增 `shared/` 仅放该大模块内跨小模块复用的契约与工具 |
| 7 | 大模块包含小模块 | 小模块按业务域平铺于大模块目录，禁止一个小模块独占 `modules/` 顶层 |
| 8 | 跨组隔离 | 大模块间禁止源码 import，跨组只经公开 HTTP 契约通信；`miniprogram/` 端工程独立 |

### 3.3 依赖方向

```mermaid
flowchart LR
    ROOT["默认项目<br/>apps/ packages/ templates/"]
    FUNCS["根 cloudfunctions/<br/>19 个云函数（按域归类，不迁入 modules）"]
    MP["modules/miniprogram/<br/>terminal + database"]
    DISP["modules/display/<br/>ws 匿名路由 + cloudrun 服务"]
    MALL["modules/mall/<br/>15 小模块 + database + shared"]
    APP["根 miniprogram/<br/>独立端工程"]
    MP -->|仅依赖默认公开能力| ROOT
    DISP -->|仅依赖默认公开能力| ROOT
    MALL -->|仅依赖默认公开能力| ROOT
    ROOT -->|禁止引用业务模块| X["modules/"]
    FUNCS -->|按域归属| MP
    FUNCS -->|按域归属| DISP
    FUNCS -->|按域归属| MALL
    APP -->|调用部署后云函数| FUNCS
```

---

## 4. 目标目录结构

```text
cloudbaseone/
├── apps/
│   ├── scripts/                        # db.ts、cloudbase-init.ts、miniprogram-ci.ts、pg-schema.ts（原位不动）
│   └── src/pages/
│       ├── Uploads/                    # 上传管理（原 modules/file 并入，默认内置页，/uploads）
│       ├── Sites/                      # 静态站点管理（原 Content/Sites/ 上移至 pages/Sites）
│       │   └── website/                # 原 website/ 官网内容并入（保留独立包配置与构建入口）
│       └── Content/                    # 文章、分类、标签等后台内容页
│           ├── hook/、layout/
│           └── ContentPage.tsx 等
├── packages/                           # 仅默认项目内容
│   ├── contracts/                      # 仅底座契约（api-response、auth、content、endpoints、file、
│   │                                   #   logging、ops、options-catalog、post-type、static-site、tenant、user、permission）
│   ├── shared-types/                   # 仅底座类型（cloudbaseone-config、global.d.ts、roles）
│   ├── shared-utils/                   # 仅底座工具（errorText、media-verify）
│   ├── database/                       # 仅底座 SQL（content、auth、config、ops、files、菜单种子等）
│   └── shadcn/、components/、blocks/、http/、fn/、register/
├── cloudfunctions/                     # 根目录：全部 19 个云函数，不迁入 modules/；按第 4.3 节归类整理
├── templates/                          # 根目录：静态站点模板
├── miniprogram/                        # 独立小程序端工程，原位不动，不在本方案组织范围
├── cloudbaseone.config.ts              # 默认配置：groups 默认空数组
│
└── modules/                            # 小程序、商城与外向屏全部内容；整目录删除即复用默认项目
    ├── miniprogram/                    # 小程序大模块（容器，不含 module.ts）
    │   ├── terminal/                   # 小模块：终端打印 Web 配置
    │   ├── database/                   # 小程序 SQL（原 packages/database 中小程序迁移与 schema）
    │   └── shared/                     # 小程序共享契约与工具
    │
    ├── display/                        # 外向屏大模块（容器，不含 module.ts）
    │   ├── ws/                         # 顾客外向屏 WsPage.tsx、module.ts 与内容管理轮播管理页 views/
    │   ├── cloudrun/                   # 常驻 WebSocket 服务（直接放服务内容，不再加一层）
    │   └── database/                   # 闲时轮播表、RPC、迁移与菜单种子
    │
    └── mall/                           # 商城大模块（容器，不含 module.ts）
        ├── agent/、content/、credit/、cs/、dashboard/
        ├── inventory/、logistics/、mall/、marketing/、member/
        ├── notify/、order/、payment/、product/、scene/
        ├── database/                   # 商城 SQL（原 packages/database 中业务迁移与 schema）
        └── shared/                     # 商城共享契约与工具（amount、order/product 类型、cs/dashboard 契约）
```

小模块内部沿用 `guide-custom-module.md` §3.1：`module.ts`、`<name>.contracts.ts`、`services/`、`database/{schema,migrations,seeds}/`、`pages/`、可选 `utils.ts`；云函数全部留在根 `cloudfunctions/`，内部沿用现有 `function.config.ts`、`index.ts`、`lib/`、`routes/`、`middleware/`、`package.json`、`tsconfig.json`。

### 4.1 内容选择结果

| 选择 | 操作 | 产出 |
| --- | --- | --- |
| 默认 | 删除 `modules/` | 认证、内容/CMS、官网与静态站点（`Sites/`）、配置、日志审计、用户角色、上传管理与数据快照后台；根 `miniprogram/` 独立工程不受影响 |
| 小程序 | 保留 `modules/miniprogram/` | 默认项目 + 终端打印 Web 配置；小程序云函数仍在根 `cloudfunctions/` |
| 外向屏 | 保留 `modules/display/` | 默认项目 + 顾客外向屏 `/ws/:storeId` 匿名路由、内容管理下的闲时轮播管理与 CloudRun WebSocket 常驻服务；轮播配置云函数在根 `cloudfunctions/display/`，状态写入在根 `cloudfunctions/service`（`/public/display/state`） |
| 商城 | 保留 `modules/mall/` | 默认项目 + 商品、订单、支付、库存、会员、营销、物流与商户运营 Web 平台；商城云函数仍在根 `cloudfunctions/` |

三个大模块可按需单独或组合保留，彼此通过公开 HTTP 契约通信；云函数保持根 `cloudfunctions/` 不变。

### 4.2 关键归位项

| 当前位置 | 目标位置 | 依据 |
| --- | --- | --- |
| `modules/file/`（页面、hook、layout、服务与类型） | `apps/src/pages/Uploads/`，在 `apps/src/register/router.ts` 的 `BUILTIN_ROUTES` 登记 `/uploads` | 上传管理归入默认模块，改为内置页；不再有 `modules/file/` 与 `packages/file/` |
| `modules/file/file.contracts.ts`、`format.ts` | 契约与端点常量放 `packages/contracts/file.ts`；格式化工具放 `packages/shared-utils/format.ts` | 默认底座共享契约与工具，云函数与上传页共用；`apps/` 引用改指这两处与 `apps/src/pages/Uploads/` |
| `modules/file/database/seeds/` 与 `packages/database/migrations/0071-0076` 文件域 SQL | `packages/database/{schema,migrations,seeds}/` | 默认底座 SQL 统一由 `packages/database/` 承载；菜单种子路径 `/file` 改为 `/uploads` |
| `website/`、`apps/src/pages/Content/Sites/` | `apps/src/pages/Sites/`（原 `Content/Sites/` 上移，官网内容并入 `Sites/website/`） | 静态站点与官网合并为默认页目录 `pages/Sites`；`apps/src/register/router.ts:42,66` 懒加载路径改指 `@apps/pages/Sites/...`；保留官网独立 `package.json` 与预渲染入口；`apps/vite.config.ts`、`apps/tsconfig.json` 与根 `tsconfig.json:10-20` 排除 `apps/src/pages/Sites/website/**`；`eslint.config.mjs:18` 忽略项 `website/scripts/**` 改为 `apps/src/pages/Sites/website/scripts/**`；`TemplatePanel.tsx:45,47` 的 `/templates/*.zip` 来自 `apps/public/templates/`，不受根 `templates/` 影响无需改；路由路径 `/content/sites` 默认保持，仅目录移动（是否改为 `/sites` 待确认） |
| `display/`、`cloudrun/display-ws/` | `modules/display/ws/`、`cloudruns/display-ws/` | 外向屏 H5 改为 `WsPage.tsx`，经 `module.ts` 的 `anonymousRoutes` 挂在主应用站点 `/ws/:storeId`，不再单独设置静态托管 page；CloudRun 常驻服务直接放 `cloudruns/display-ws/`；`eslint.config.mjs` 移除 `display/app.js` 忽略项；CloudRun 部署脚本路径改为 `cloudruns/display-ws/` |
| `modules/terminal/` | `modules/miniprogram/terminal/` | 小程序大模块包含终端打印配置小模块 |
| `modules/{15 个商城小模块}/` | `modules/mall/` 下同名目录 | 商城大模块包含小模块；内容审核为 `modules/mall/content/` |
| 根 `cloudfunctions/` 全部 19 个函数 | **保持根 `cloudfunctions/` 不动**，不迁入 `modules/` | 用户要求云函数位置不变；`cbf` 只扫描根 `cloudfunctions/*`，迁移需改框架构建脚本 |
| `cloudfunctions/*/` 中 65 处 `modules/` 契约引用 | 契约移入 `cloudfunctions/<name>/`（自包含），小模块前端单向引用根云函数契约 | 保证根 `cloudfunctions/` 对 `modules/` 零引用，删除 `modules/` 后云函数仍可构建 |
| `cloudfunctions/content/routes/miniprogram.ts`、`cloudfunctions/auth/routes/terminal-login.ts` | 保留根 `cloudfunctions/`，归属小程序域，整理建议见 §4.3 | 底座函数中的小程序路由，与默认项目职责重叠，可抽出到同域函数但路径变更影响小程序端 |
| `packages/database/{migrations,schema}/` 中业务 SQL 与小程序 SQL | 按域逐文件归位：商城小模块 `modules/mall/<name>/database/`、`modules/miniprogram/database/`；业务迁移从 `0052_amount_cents.sql` 起（不止 0055），小程序为 `0136–0144` | `packages/database/` 仅保留底座 SQL；迁移编号不变，保持 `schema_migrations` 有效；`schema/` 不参与 `db:sync`，仅作全新建库参考 |
| `packages/contracts/cs.ts`、`permission.ts` 中业务权限码 | `cs.ts` 随根云函数自包含（`cloudfunctions/service/`，拆分后归 `cloudfunctions/cs/`），`packages/contracts/index.ts` 移除导出；`permission.ts` 中业务权限码保留根共享契约（云函数守卫与前端共用），按 `groups` 裁剪矩阵，并同步 `packages/database/migrations/0051_retire_legacy_auth.sql` 角色权限数据；`packages/contracts/dashboard.ts` 是系统监控契约（`MetricsSnapshot`/`CloudbaseModuleCredits`，`cloudfunctions/system` 与 GatewayMonitor 使用），属默认底座，留在 `packages/contracts/` | `packages/` 只留默认内容；根云函数不得反向引用 `modules/` |
| `packages/shared-types/{order,product,scene}.ts` | `order.ts`、`product.ts` 随 `cloudfunctions/order/`、`cloudfunctions/product/` 自包含（根云函数已引用，迁入 `modules/` 会破坏删除隔离）；`scene.ts` 当前无引用，核查后删除或合并进 `modules/mall/scene/scene.contracts.ts` | 业务类型归云函数契约或所属小模块，不让根云函数引用 `modules/` |
| `packages/shared-utils/amount.ts` | 迁入 `packages/fn/amount.ts`（云函数公共包）或随各云函数自包含；**不得**迁入 `modules/mall/shared/` | `cloudfunctions/inventory/marketing/member/product/scene` 已引用该工具，根云函数不能指向 `modules/` |
| `cloudfunctions/service/index.ts` 挂载的 8 组路由 | 保留根 `cloudfunctions/service` 现状，按 §4.3 拆分建议推进 | 现为 file/notify/cs/offline/terminal-sync/cloud-api/mini-view/notify-subscribe 混合，跨全部套件 |
| `modules/content/`（内容审核）→ `modules/mall/content/` | 小模块名仍为 `content`，`Moderation.page.ts` 无 `path`，两层扫描后推导为 `/content/moderation` | 与内置 `/content/posts|pages|categories|tags|sites` 同前缀但不冲突；如需避免混淆可显式设 `path`，但会改现有菜单种子，列为可选 |
| `__tests__/` 中 46 个引用 `modules/` 路径的测试 | 同步更新两层路径与 `@packages/contracts` 业务导出引用 | 拆分后测试导入与断言路径需随目录调整 |
| `docs/guide-custom-module.md`、`docs/framework.md`、`docs/index.md`、`README.md`、`apps/scripts/README.md`、`modules/*/README.md` | 同步模块路径基线、README 链接与目录说明（`modules/<group>/<name>/`、根 `cloudfunctions/` 契约自包含、`apps/src/pages/Sites/`、`apps/src/pages/Uploads/`） | 文档与代码同批同步，避免链接失效与规则冲突 |

### 4.3 云函数归类与整理

20 个消费端云函数均留在根 `cloudfunctions/`（含外向屏轮播 `display`），HTTP 路径 `/<name>` 与前端端点常量保持不变；合并或拆分如变更路径，须同步前端 `Endpoint` 常量与 `miniprogram/services/`。

| 归类 | 云函数 | 体量（行） | 整理建议 |
| --- | --- | --- | --- |
| 默认（5） | `auth`、`content`、`options`、`system`、`auditor` | 838 / 4676 / 2109 / 1984 / 405 | 保持独立；`auth` 的 `terminal-login.ts` 与 `content` 的 `miniprogram.ts` 属小程序分支，可抽出但会改路径，列为可选 |
| 外向屏（1） | `display` | 约 300 | 新增根云函数，HTTP 路径 `/display`：仅承载管理端点 `/display/admin/playlists{,/save,/delete}`，按 `content:read`/`content:update` 鉴权，经 `display_playlist_*` RPC 写 PG；播放端的状态与轮播配置统一由 `cloudruns/display-ws/` 单条 WebSocket 下发 |
| 混合（1） | `service` | 约 2380 | **已按域内部分域（保路径）**：`routes/domains.ts` 将 `buildRoutes`（notify + file）、`cs`、`offline`、`terminal-sync`、`cloud-api`、`mini-view`、`notify-subscribe` 8 组路由按默认文件域、商城域、小程序域装配，`index.ts` 只做运行时装配，路由顺序与 `/service/*` 路径不变；`/public/display/state` 暂留 `cloud-api`。独立函数拆分（拆出 `files`/`notify`/`cs`/`miniprogram` 并迁移网关与小程序端点）列为后续独立变更 |
| 商城（11） | `product`、`order`、`payment`、`member`、`marketing`、`credit`、`logistics`、`scene`、`inventory`、`dashboard`、`agent` | 615–2386 | 不建议互相合并：各自独立域、权限与端点前缀，合并会扩大部署包、放大冷启动与故障面，并迫使前端改路径 |
| 终端（2） | `terminal`、`jobs` | 780 / 343 | 保持独立；`jobs` 的 5 项任务跨商城（`daily_stats_snapshot`、`forecast_snapshot_generate`、`member_point_expire`、`coupon_expire`）与小程序（`offline_draft_list`），按启用套件过滤需先定义云函数读取 `groups` 的机制，列为后续独立变更 |
| 平台（0 新增） | — | — | `auditor`（event 触发）与 `jobs`（HTTP 内部调度）触发模型不同，不合并 |

本次实施范围：① `service` 按域内部分域、保持路径不变；② 核查跨套件分支与无调用路由（现有路由均有测试与调用方，无明确可删对象）。后续独立变更：独立函数拆分与网关路径迁移、`jobs` 按套件过滤、`auth/terminal-login` 与 `content/miniprogram` 抽出。

### 4.4 `packages/` 内容审计与归位

结论：`packages/` 中只有 `database/` 的业务 SQL 与无引用的类型可直接迁入 `modules/`；其余业务契约、类型与工具被根 `cloudfunctions/` 引用，只能随云函数侧自包含或保留根公共层，否则删除 `modules/` 后根云函数无法构建。

| 文件/目录 | 归属 | 处理 |
| --- | --- | --- |
| `packages/database/migrations/` 商城业务：`0052_amount_cents`、`0055–0070`、`0081`、`0085–0121`、`0124–0134` | 商城 | 按域迁入 `modules/mall/<name>/database/migrations/`，文件名不变 |
| `packages/database/migrations/0136–0144` | 小程序/商城 | 小程序平台/顾客/成长/员工/合规/离线迁 `modules/miniprogram/database/`；`0142–0144` 库存/打印/订阅按域归商城或小程序 |
| `packages/database/migrations/` 默认保留：`0004–0051` 中底座、`0053–0054` config、`0071–0076` files、`0077–0078` config、`0079–0084` ops、`0122–0123` website、`0135` snapshot | 默认 | 保留 `packages/database/` |
| `packages/database/schema/` 业务文件：`0014–0023`、`0035–0038`、`0039–0070`、`0073–0083`、`0085–0093` 中对应上述业务域；默认保留 `0024–0034`（files/ops/config）、`0071–0072`（website）、`0084`（snapshot_restore） | 商城/小程序 | 按域迁入各模块 `database/schema/`；`schema/` 不参与 `db:sync` |
| `packages/shared-types/scene.ts` | 商城 | 当前无引用（仅自身文件），核查后删除或并入 `modules/mall/scene/scene.contracts.ts` |
| `packages/shared-types/{order,product}.ts` | 商城 | 被根 `cloudfunctions/order`、`product` 引用，不能迁 `modules/`；改为云函数侧自包含（`cloudfunctions/order/order.types.ts`、`cloudfunctions/product/product.types.ts`），模块前端单向引用根 |
| `packages/shared-utils/amount.ts` | 商城/通用金额工具 | 被根 `cloudfunctions/{inventory,marketing,member,product,scene}` 引用，迁 `packages/fn/amount.ts`，不进 `modules/` |
| `packages/contracts/cs.ts` | 商城客服 | 被根 `cloudfunctions/service/routes/cs.ts` 引用，随云函数侧自包含（拆分后归 `cloudfunctions/cs/`），`modules/mall/cs` 单向引用 |
| `packages/contracts/permission.ts` 业务权限码 | 跨层共享 | 根云函数守卫与前端共用，保留根 `packages/contracts/permission.ts`，按 `groups` 裁剪矩阵，并同步 `0051_retire_legacy_auth.sql`；不迁 `modules/` |
| `packages/contracts/dashboard.ts` | 默认底座 | 系统监控与云开发套餐契约（`MetricsSnapshot`、`CloudbaseModuleCredits`），由 `cloudfunctions/system` 与 `apps` 的 GatewayMonitor 使用；**不是** `modules/dashboard` 经营看板契约，保留根 |
| `packages/fn/` 中 `credit-client.ts`、`export-credit.ts`、`scene-customer.ts`、`terminal-session.ts`、`wechat-openapi.ts` | 云函数公共层 | 被根云函数经 `@packages/fn` 引用，保留 `packages/fn/`；按套件裁剪由云函数调用处按 `groups` 守卫，不迁 `modules/` |
| `packages/fn/` 其余（`config`、`logging*`、`security-headers`、`tenant-auth`、`tenant-session`、`index`） | 默认底座 | 保留 |
| `packages/components/`（含 `MediaPickerDialog.tsx` 默认上传与媒体选择）、`packages/blocks/`、`packages/http/`、`packages/register/`、`packages/shadcn/` | 默认底座 | 全部通用，保留 |
| `packages/contracts/` 其余（`api-response`、`auth`、`content`、`endpoints`、`logging`、`ops`、`options-catalog`、`post-type`、`static-site`、`tenant`、`user`、`permission` 底座部分）、`packages/shared-types/`（`cloudbaseone-config`、`global.d.ts`、`roles`）、`packages/shared-utils/`（`errorText`、`media-verify`） | 默认底座 | 保留 |

规则：被根 `cloudfunctions/` 或 `apps/` 引用的契约、类型与工具一律不得放入 `modules/`，处理方式为「云函数侧自包含」或「保留根公共层」；只有不被根运行时引用的业务文件（SQL、无引用类型）可直接迁入 `modules/`。

---

## 5. 选择与构建机制

### 5.1 配置契约

```ts
/**
 * 站点配置：声明启用的大模块、小模块白名单与登录方式。
 * 复用约定：默认 Web 项目始终可用；groups 驱动小模块过滤与 SQL 扫描范围；云函数全部保留根 cloudfunctions/。
 * 关键约束：enabledModules 中的小模块必须属于 groups 中的大模块，否则启动期抛错。
 */
export interface CloudbaseOneConfig {
    groups: readonly ('miniprogram' | 'display' | 'mall')[]
    enabledModules: string[]
    loginMethods: LoginMethod[]
}
```

### 5.2 路径推导与构建调整

- `packages/register/aggregate.ts:13-18`：扫描统一为 `@modules/*/*/pages/**/*Page.tsx`、`@modules/*/*/pages/**/*.page.ts` 与 `@modules/*/*/module.ts`；`modules/` 不存在时 `import.meta.glob` 返回空集合，内置路由不受影响。
- `packages/register/resolve-path.ts:6-17`：`PAGE_PATH_PATTERN`、`MODULE_NAME_PATTERN` 与 `resolveModuleName` 同步适配两层结构，均取小模块目录名，推导为 `/<小模块>/...`。
- `packages/register/aggregate.ts` 的 `collectPages` 过滤函数同样依赖 `resolveModuleName`，需确认 `enabledNames` 白名单按小模块名过滤仍成立。
- `apps/scripts/db.ts:34,73-83`：扫描 `packages/database/`（底座）与已启用大模块内小模块 `database/`；无 `modules/` 时只执行 `packages/database/`。
- 云函数构建与部署：云函数全部留在根 `cloudfunctions/`，`cbf` 只扫描根 `cloudfunctions/*`，现有构建机制无需改动；消费端自建函数全部参与构建（`CLOUDBASE_FUNCTIONS` 仅控制框架包 optional 函数），按需部署用 `cbf deploy --only <函数名>`。
- `cloudfunctions/*/` 中 65 处 `modules/<name>/<name>.contracts` 相对引用改为云函数侧自包含（契约放在 `cloudfunctions/<name>/` 内；文件域 `file` 契约放默认底座 `packages/contracts/file.ts`），小模块前端单向从根云函数契约或默认契约导入；根 `cloudfunctions/` 不引用 `modules/`，删除 `modules/` 后根云函数仍可独立构建。
- `apps/src/pages/Sites/website/`：原 `website/` 内容并入 `pages/Sites`，保留官网独立 `package.json`、`vite.config.ts`、`scripts/prerender.mjs`，构建脚本按新路径执行；`apps/vite.config.ts`、`apps/tsconfig.json` 排除 `src/pages/Sites/website/**`。
- `apps/src/register/router.ts:42,66`：站点管理懒加载路径改为 `@apps/pages/Sites/SiteListPage` 与 `@apps/pages/Sites/Detail/SiteDetailPage`。
- `pnpm-workspace.yaml`：移除 `website`、`cloudrun/*` 及子包条目；官网与常驻服务不再设独立 workspace 包，`ws` 依赖由根 `package.json` 提供，`cloudfunctions/*` 保持不动。
- 根 `tsconfig.json:10-20`：`include` 中 `website/src/**`、`website/vite.config.ts` 改为 `apps/src/pages/Sites/website/**`，并从主应用类型检查排除官网目录；`eslint.config.mjs` 移除 `display/app.js` 忽略项（外向屏页面已迁入 `modules/display/ws/WsPage.tsx`）。
- `apps/scripts/cloudbase-init.ts`：核对部署与播种步骤；云函数不迁移，若 `service` 拆分则同步函数名与调用路径。

### 5.3 构建与生成链路

```mermaid
flowchart LR
    A["默认项目 + modules/ 保留内容"] --> B["cloudbaseone.config.ts<br/>groups + enabledModules"]
    B --> C["扫描 modules/&lt;group&gt;/&lt;name&gt;/module.ts"]
    C --> D["packages/register<br/>按小模块推导路由"]
    B --> E["cbf build<br/>根 cloudfunctions/ 全部函数（不迁入 modules）"]
    B --> F["apps/scripts/db.ts<br/>packages/database + 启用大模块 SQL"]
    B --> G["权限矩阵<br/>底座 + 启用小模块权限"]
    D --> I["前端产物"]
    E --> J["部署包"]
    F --> K["数据库执行"]
    G --> L["鉴权与菜单"]
    B --> N["apps/src/pages/Sites/website<br/>官网独立预渲染"]
    A --> M["删除 modules/ → 默认项目（云函数仍留根 cloudfunctions/）"]
```

### 5.4 复用方式

新项目复用默认项目只需删除 `modules/` 整个目录，并保持 `groups: []`：无需改动 `apps/`、`packages/`、`templates/`、`apps/scripts/` 或根配置，直接执行 `pnpm install`、`pnpm run dev` 与 `pnpm run cloudbase:deploy`。云函数全部留在根 `cloudfunctions/`，常驻服务统一在根 `cloudruns/`：`cbf build`/`verify`/`deploy` 同时处理云函数与云托管服务，默认部署可改用 `pnpm exec cbf deploy --only auth,content,options,system,auditor,service` 或新增项目的函数白名单；根 `miniprogram/` 是独立端工程，原位保留并按需单独处理。若要叠加小程序、外向屏或商城，则拷贝对应大模块目录到 `modules/` 并在 `groups` 中声明。

---

## 6. 可扩展性与删除隔离验收

### 6.1 新增内容

- 新增可选套件：在 `modules/<new-group>/` 下建立小模块目录、`database/` 与可选 `shared/`，在 `CloudbaseOneConfig.groups` 类型中追加 id。
- 新增小模块：在所属大模块下按 `guide-custom-module.md` 新建 `<name>/`、SQL 与契约；云函数放根 `cloudfunctions/<name>/`。
- 新增默认能力：放仓库根默认项目对应位置，不进入 `modules/`。

### 6.2 删除隔离验收门禁

| 编号 | 验收项 | 验证方式 |
| --- | --- | --- |
| SO-00 | 删除 `modules/` 后默认项目完整可用 | 将 `modules/` 移出且 `groups: []` 后执行 `pnpm run typecheck`、`pnpm run build`、`pnpm run cloudbase:build`、`pnpm run cloudbase:verify` 全部通过，且 SO-01 静态扫描零命中；`pnpm run test` 仅要求默认项目测试子集通过，依赖业务模块 SQL/页面/契约的 53 个测试文件不纳入纯默认项目门禁 |
| SO-01 | 根级对 `modules/` 的引用为零 | 静态扫描根级目录（除 `modules/`）对 `@modules/*` 与 `modules/` 相对路径的引用，命中数为 0 |
| SO-02 | `modules/` 顶层无小模块与 `module.ts` | 扫描 `modules/*/module.ts` 命中数为 0 |
| SO-03 | `packages/` 无小程序与商城内容 | 扫描 `packages/` 无业务 SQL、业务契约、业务类型与业务工具；`packages/contracts/index.ts` 不含业务导出 |
| SO-04 | 云函数位置不迁移 | 全部云函数位于根 `cloudfunctions/`，`modules/` 内无 `cloudfunctions/` 目录；函数名与 HTTP 路径保持不变 |
| SO-05 | 未启用大模块的 SQL、路由、菜单与权限码不出现 | `apps/scripts/db.ts`、`buildAggregatedRegister` 与权限矩阵仅含默认项目与启用大模块 |
| SO-06 | 各套内容质量门禁通过 | 完整仓库执行 `pnpm run lint`、`pnpm run typecheck`、`pnpm run test`、`pnpm run build` 全部通过；按套单独执行需先将 `__tests__` 拆分为 core 与 suites 两组，列为后续 |

- 外向屏闲时轮播：无支付请求（IDLE）时按内容管理配置播放已上传图片/视频，支持顺序/随机、切换效果与间隔秒数；门店配置优先于全局配置；文件域上传白名单扩展至 MP4/WebM/OGG 视频并做魔数校验。播放端仅建立一条到常驻服务的 WebSocket，连接时同时收到 `STATE` 与 `PLAYLIST`，状态写入经 `cloudfunctions/service` 落库后转发到常驻服务 `POST /state` 统一广播；常驻服务位于根 `cloudruns/display-ws/`，由 `cbf` 统一构建生成 ESM 单文件与 Dockerfile 并经 `tcb cloudrun deploy` 发布，避免多请求与状态断链。

**验收口径说明**：业务契约唯一事实来源放 `cloudfunctions/<name>/<name>.contracts.ts`（小模块前端单向引用，不再保留模块内 `<name>.contracts.ts`）；静态站点路由保持 `/content/sites`，`packages/contracts/permission.ts` 权限矩阵与角色权限数据保持全量、不按 `groups` 裁剪，套件隔离仅作用于路由与 SQL 扫描；官网目录 `apps/src/pages/Sites/website/**` 从主应用 `tsconfig.json` 与 ESLint 排除，由独立预渲染脚本构建。

### 6.3 冲突处理

小模块名、路由路径、权限码、菜单分组键、云函数名与迁移文件名必须全项目唯一；重复时启动期或生成期显式报错，禁止去重兜底。

---

## 7. 代码索引与验证

| 位置 | 整理动作 |
| --- | --- |
| `apps/src/register/router.ts` | 保持 13 条内置路由归属默认项目并新增 `/uploads` 上传管理内置路由（替代原 `/file`）；同步修订 `README.md:108`、`docs/framework.md:89` 中过时的 `/media` 描述 |
| `apps/src/hooks/useMediaAdmin.ts`、`apps/src/services/index.ts`、`apps/src/pages/Snapshots/` | 引用改指 `apps/src/pages/Uploads/` 的服务与类型、`packages/contracts/file.ts` 与 `packages/shared-utils/format.ts`，清零根级对 `modules/` 的依赖 |
| `modules/file/` → `apps/src/pages/Uploads/` + `packages/contracts/file.ts` + `packages/shared-utils/format.ts` + `packages/database/` | 上传管理整体并入默认模块内置页；文件域云函数路由整理见 §4.3 |
| `website/`、`apps/src/pages/Content/Sites/` → `apps/src/pages/Sites/` | 静态站点管理上移至 `pages/Sites`，官网并入 `Sites/website/`；同步 `router.ts:42,66` 懒加载路径、保留独立包配置并从 `apps/` 构建与 tsconfig 排除 |
| `display/`、`cloudrun/display-ws/` → `modules/display/ws/`、`cloudruns/display-ws/` | 外向屏页面改为 `modules/display/ws/WsPage.tsx` 并以匿名路由 `/ws/:storeId` 随主应用站点发布，`cloudrun/` 直接把原 display-ws 服务内容放进去 |
| `modules/terminal/` → `modules/miniprogram/terminal/`；其余 15 个小模块 → `modules/mall/` | 大模块包含小模块；内容审核为 `modules/mall/content/` |
| 根 `cloudfunctions/` 全部 19 个函数 | 保持根目录与路径不变；按 §4.3 归类整理（拆分 `service` 混合路由、`jobs` 任务按套件过滤、清理跨套件分支） |
| `cloudfunctions/*/` 中 65 处 `modules/` 契约引用 | 契约改为云函数侧自包含，小模块前端单向引用根云函数契约；根 `cloudfunctions/` 不引用 `modules/` |
| `cloudfunctions/content/routes/miniprogram.ts`、`cloudfunctions/auth/routes/terminal-login.ts` | 保留根 `cloudfunctions/`；按 §4.3 建议抽出至同域函数（涉及小程序端路径同步，列为可选） |
| `packages/database/` 业务 SQL → `modules/mall/<name>/database/`、`modules/miniprogram/database/` | `packages/database/` 仅保留底座 SQL |
| `packages/contracts/cs.ts`、`permission.ts` 业务权限码、`packages/shared-types/{order,product}.ts`、`packages/shared-utils/amount.ts` | 契约与类型随根云函数自包含（`cloudfunctions/service/`、`cloudfunctions/order/`、`cloudfunctions/product/`）；`amount.ts` 迁 `packages/fn/amount.ts`；`scene.ts` 无引用核查后删除或并入 `modules/mall/scene/`；`contracts/index.ts` 移除 `cs` 导出；`contracts/dashboard.ts` 属默认底座保留，`permission.ts` 业务权限码保留根共享按 `groups` 裁剪 | 根云函数不得引用 `modules/`；`packages/` 只留默认内容 |
| `packages/fn/` 业务适配文件（`credit-client`、`export-credit`、`scene-customer`、`terminal-session`、`wechat-openapi`） | 保留 `packages/fn/` 云函数公共层；在云函数调用处按 `groups` 守卫 | 被根云函数引用，迁 `modules/` 会破坏删除隔离 |
| `packages/database/` 业务迁移与 schema（`0052`、`0055–0070`、`0081`、`0085–0134` 业务部分、`0136–0144`；默认保留 `0053–0054`、`0071–0076`、`0077–0084`、`0122–0123`、`0135`） | 按域迁入 `modules/mall/<name>/database/`、`modules/miniprogram/database/` | 迁移编号不变；`schema/` 不参与 `db:sync` |
| 角色权限种子 `packages/database/migrations/0051_retire_legacy_auth.sql` | 按启用模块同步角色权限数据，与前端权限矩阵一致 | 权限码拆分后数据库数据必须同批更新 |
| `__tests__/` 中含 `modules/` 路径的 46 个测试文件 | 更新为 `modules/<group>/<name>/` 两层路径与根云函数契约导入 | 测试与代码同批通过 |
| `tsconfig.json:10-20`、`eslint.config.mjs:18` | 忽略项改为 `apps/src/pages/Sites/website/**`；`apps/tsconfig.json` 排除官网目录；外向屏页面迁入 `modules/display/ws/WsPage.tsx` | 类型检查与 lint 覆盖范围同步 |
| `docs/guide-custom-module.md`、`docs/framework.md`、`docs/index.md`、`README.md`、`apps/scripts/README.md`、`modules/*/README.md` | 同步模块路径基线、索引链接与目录说明 | 文档与代码同批修订 |
| `packages/register/{aggregate,resolve-path}.ts`、`apps/scripts/db.ts` | 扫描与路径推导适配两层结构，兼容 `modules/` 不存在 |
| `pnpm-workspace.yaml`、`cloudbaseone.config.ts`、`packages/shared-types/cloudbaseone-config.ts` | 更新 workspace 条目；配置增加 `groups` 并驱动小模块过滤与 SQL 范围；云函数留在根 `cloudfunctions/` |

验证命令（在项目根通过 `pnpm` 执行）：

```bash
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run build
pnpm run cloudbase:build
pnpm run cloudbase:verify
```

删除隔离验证：临时移出 `modules/` 并将 `groups` 置空后按 SO-00 口径执行验证，再恢复目录与配置。

建议实施顺序：

1. **先解耦契约**：把根云函数对 `packages/` 业务契约、类型与工具的引用改为云函数侧自包含（`cloudfunctions/<name>/`、`packages/fn/amount.ts`），清理 `packages/contracts/index.ts` 业务导出；此步不移动任何目录，只保证根级对 `modules/` 零引用。
2. **改注册与脚本适配两层结构**：`packages/register/{aggregate,resolve-path}.ts`、`apps/scripts/db.ts` 支持 `modules/<group>/<name>/`；此时目录仍为一层，改造必须向后兼容一层与两层（切换期内），或一次性迁移完成后同步验证。
3. **搬迁默认内置页**：`modules/file/` → `apps/src/pages/Uploads/`、`website/` 与 `Content/Sites/` → `apps/src/pages/Sites/`，同步 `router.ts`、根 `tsconfig.json`、`eslint.config.mjs`、`pnpm-workspace.yaml`。
4. **按大模块归位业务内容**：小程序与商城的 SQL、契约、前端小模块迁入 `modules/miniprogram/`、`modules/mall/`；`display/`、`cloudrun/display-ws/` 迁入 `modules/display/ws/` 与 `cloudruns/display-ws/`；同步测试与文档。
5. **云函数内部整理**：`service` 按域内部分域（`routes/domains.ts`），云函数目录与 HTTP 路径保持不变；独立函数拆分与 `jobs` 按套件过滤列为后续独立变更。
6. **验证门禁**：逐项执行 §6.2 的 SO-00～SO-06 与第 7 节验证命令。
