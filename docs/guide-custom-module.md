> **现行模块声明约定**：每个大模块统一一个 `modules/<group>/module.ts`，通过 `defineGroupModule({ name, schema?, modules: [...] })` 聚合声明小模块的菜单分组、补充路由、小部件、`options` 与数据库 `schema`（大模块级 SQL 使用，小模块条目亦可声明 `schema` 覆盖）；小模块目录不再单独提供 `module.ts`。页面仍位于 `modules/<group>/<name>/pages/` 并由约定式扫描发现。下文示例中按小模块 `module.ts` 的写法请并入对应大模块 `module.ts` 的 `modules` 条目。

# 自定义模块编写规范与模板

| 项 | 值 |
| --- | --- |
| 状态 | 生效 |
| 版本 | 1.6.0 |
| 日期 | 2026-12-28 |
| 适用范围 | 项目根 `modules/<group>/<name>/` 下新增的自定义模块（模块声明、契约、服务、数据库脚本、页面、补充路由、仪表盘小部件）、对应 `cloudfunctions/<name>/` 及 `cloudbaseone.config.ts` 启停配置 |
| 需求等级 | RFC 2119：必须（MUST）、禁止（MUST NOT）、应当（SHOULD）、可以（MAY） |

---

## 目录

- [1. 概述](#1-概述)
- [2. 术语与格式约定](#2-术语与格式约定)
- [3. 文件结构与职责](#3-文件结构与职责)
- [4. 规则清单与验收标准](#4-规则清单与验收标准)
- [5. 模板](#5-模板)
- [6. 验收核对清单](#6-验收核对清单)

---

## 1. 概述

### 1.1 目标读者与用途

| 项 | 说明 |
| --- | --- |
| 目标读者 | 在 `cloudbaseone` 中开发自定义业务模块的工程师与 AI 辅助编码工具 |
| 用途 | 统一自定义模块的声明方式、契约与数据库脚本归属、约定式页面落盘规则、启停与冲突处理、权限与数据层边界，使新增模块无需改动公共目录与框架路由表即可被自动发现与加载 |
| 使用方式 | 新建模块时按第 3 节建立目录、按第 5 节复制模板、按第 4 节逐条落实、按第 6 节核对验收；代码评审以规则编号引用条目 |

### 1.2 需求等级约定

| 等级 | 含义 | 验收处理 |
| --- | --- | --- |
| 必须 / 禁止 | MUST / MUST NOT，强制约束 | 不满足即判定为不合规，不得合并 |
| 应当 | SHOULD，推荐采用 | 偏离时须在评审中说明理由 |
| 可以 | MAY，可选组织方式 | 由实现者按模块复杂度决定 |

### 1.3 适用范围与优先级

本规范适用于 `modules/<group>/<name>/` 下的自定义模块及 `cloudbaseone.config.ts` 的 `enabledModules`。规则冲突时按以下顺序裁决，序号越小优先级越高：

1. 安全红线与全局强制规范（源文件头部文档注释、导入顺序、禁止 `any`、禁止双重断言、禁止 `eslint-disable`）。
2. 本规范第 4 节标记为「必须 / 禁止」的条目。
3. 本仓库现有代码实现（`packages/register/`、`apps/src/register/router.ts`、`apps/vite.config.ts`、`cloudbaseone.config.ts`）。
4. [`guide-page-module.md`](./guide-page-module.md) 关于模块内部页面数据层的规则。
5. 本规范标记为「应当 / 可以」的条目。

文档与代码冲突时，以代码实际实现为事实来源，并同步修订本文档。

### 1.4 例外情况

| 场景 | 例外内容 |
| --- | --- |
| 纯声明模块 | 仅提供补充路由或仪表盘小部件、无约定式页面的模块，只需 `module.ts`，可不建 `pages/`（CX-01） |
| 占位页面 | 仅展示静态提示的极简页面可不建 `hook/`、`layout/` 与 `block/`，但仍须配齐 `XXX.page.ts`（CX-02） |
| 简单页面逻辑 | 模块内页面数据层满足 `guide-page-module.md` §1.4 时，允许保留单文件 `useXxx.ts` 而不拆分三件套 |
| 内置功能页 | 新增应用内置页走 `apps/src/pages/` 与 `apps/src/register/router.ts` 的 `BUILTIN_ROUTES`，不适用本规范 |

---

## 2. 术语与格式约定

### 2.1 术语表

| 术语 | 定义 |
| --- | --- |
| 自定义模块 | 位于项目根 `modules/<group>/<name>/`、由约定式扫描自动发现的业务扩展单元，通过 `defineModule` 自描述 |
| 模块声明 | `modules/<group>/<name>/module.ts`，默认导出 `ModuleDefinition`，声明模块名、菜单分组、补充路由、小部件与可添加配置项目录 |
| 模块配置项 | `module.ts` 中 `options` 字段声明的可添加配置项，供管理页二级下拉选择，不自动播种 |
| 约定式页面 | `modules/<group>/<name>/pages/**/*Page.tsx`，由 `import.meta.glob` 扫描并经 `React.lazy` 懒加载 |
| 页面元数据 | 与页面组件同目录、同前缀的 `XXX.page.ts`（如 `MerchantPage.tsx` 对应 `Merchant.page.ts`），默认导出 `PageMeta`，同步加载并参与路由与鉴权装配 |
| 路径推导 | `packages/register/resolve-path.ts` 将 `modules/<group>/<name>/pages/<相对目录>/XXXPage.tsx` 转为 `/<name>/<相对目录>`，仅由目录决定路径，`[param]` 目录转为 `:param` |
| 补充路由 | 在 `module.ts` 的 `routes` 中显式声明的 `FrontendRoute`，用于约定式页面之外的路由 |
| 仪表盘小部件 | 在 `module.ts` 的 `widgets` 中显式声明的 `DashboardWidget`，由仪表盘页按 `id` 渲染 |
| 启用列表 | `cloudbaseone.config.ts` 的 `enabledModules`，空数组表示加载全部已发现模块，非空时按模块名白名单过滤 |
| 资源键 | `queryKey` 的首元素，对应业务资源名，用于写操作后的缓存失效 |

### 2.2 命名格式

| 对象 | 格式 | 示例 |
| --- | --- | --- |
| 模块目录 | `modules/<group>/<name>/`，`<name>` 小写字母开头，仅含小写字母、数字与下划线 | `modules/mall/merchant/` |
| 模块声明 | `module.ts`，默认导出 `defineModule(...)` | `modules/mall/merchant/module.ts` |
| 约定式页面组件 | `pages/**/XXXPage.tsx`，默认导出组件 `XXXPage` | `pages/MerchantPage.tsx` → `MerchantPage` |
| 页面元数据 | `pages/**/XXX.page.ts`，默认导出 `PageMeta` | `pages/Merchant.page.ts` |
| 动态参数目录 | `pages/[param]/XXXPage.tsx` | `pages/[id]/MerchantDetailPage.tsx` → `/merchant/:id` |
| 模块内部目录 | 按 `guide-page-module.md` 组织：`Xxx.types.ts`、`hook/`、`layout/`、`block/` | `pages/hook/useMerchant.ts` |
| 模块名 | 与目录名一致，且全项目唯一 | `merchant` |
| 菜单分组键 | `<name>` 或 `<name>_<子域>`，全项目唯一 | `merchant` |
| 小部件 `id` | `<name>_<语义>`，全项目唯一 | `merchant_summary` |
| 事件回调 | `handle` + 动作；JSX 属性 `on` + 动作 | `handleSubmit`、`onSubmit={handleSubmit}` |
| 布尔字段 | `is` / `has` / `should` / `can` / `did` / `will` 前缀 | `isMenu`、`isPending`、`isLoading` |
| 缓存键 | `[resource, ...params, 'list' \| 'detail']` | `['merchant', 'list', page]` |
| 模块契约 | `<name>.contracts.ts`，位于模块根，命名导出 DTO、端点常量与 `<Name>Permission` | `modules/mall/merchant/merchant.contracts.ts` |
| 模块权限码常量 | `<Name>Permission`（PascalCase），与模块名对应 | `MerchantPermission.READ` |
| 模块服务 | `services/<name>.service.ts`，命名导出 `<name>Service` | `modules/mall/merchant/services/merchant.service.ts` |
| 模块数据库脚本 | `database/{schema,migrations,seeds}/`，迁移文件名全局唯一；模块 schema 在 `module.ts` 声明，留空回退 `PG_SCHEMA` | `modules/mall/merchant/database/migrations/0032_merchant_domain.sql` |
| 模块云函数 | `cloudfunctions/<name>/`，HTTP 触发路径 `/<name>` | `cloudfunctions/merchant/` |

### 2.3 代码格式

| 项 | 约定 |
| --- | --- |
| 文件头 | 物理首行为 3–8 行纯中文 JSDoc，覆盖职责、复用约定、关键约束；使用客户端特性时紧邻其下为 `'use client'`，中间不留空行 |
| 缩进 | 4 个空格，禁止 Tab |
| 字符串与语句 | 单引号，语句末尾不加分号，文件末尾保留一个空行 |
| 导出 | `module.ts` 与 `XXX.page.ts` 默认导出以适配约定式扫描；页面组件 `XXXPage` 默认导出以适配 `React.lazy`；其余模块、Hook、子组件一律命名导出 |
| 导入顺序 | builtin → external → internal（`@apps/**` 等）→ sibling → index → type；组内字母升序不区分大小写；组间无空行 |
| 路径别名 | `@apps/*`、`@components/*`、`@modules/*`、`@packages/*`；无 `@shared/*` |
| 类型断言 | 禁止 `as unknown as X` 双重断言，使用类型收窄或修正泛型 |
| 注释开关 | 禁止 `eslint-disable` 系列注释 |

---

## 3. 文件结构与职责

### 3.1 标准目录

```text
modules/<group>/<name>/
├── README.md                        # 模块详细设计文档（开源标准 11 章，以生效代码为事实来源）
├── module.ts                        # 模块声明：defineModule 定义名称、数据库 schema、分组、补充路由、小部件与可添加配置项目录 options
├── utils.ts                         # 可选：模块内纯函数工具（契约放对应云函数目录，前端单向引用）
├── services/
│   └── <name>.service.ts            # 模块服务层：统一经 @apps/utils 调用本模块云函数端点
├── database/
│   ├── schema/                      # 全新建库最终态 SQL（本模块业务表、RLS、RPC）
│   ├── migrations/                  # 增量迁移 SQL（文件名全局唯一，按文件名升序执行）
│   └── seeds/                       # 权限码、菜单与业务种子（幂等）
├── views/                           # 可选：补充路由组件（避开 pages/**/*Page.tsx 约定式扫描）
├── widgets/                         # 可选：仪表盘小部件组件
└── pages/
   ├── XXXPage.tsx                   # → /<name>（默认导出 XXXPage 组件，懒加载）
   ├── XXX.page.ts                   # 同前缀 PageMeta：标题、路径、权限与菜单标记
   ├── Xxx.types.ts                  # 业务类型（页面模块内部复用，遵循 guide-page-module.md）
   ├── hook/
   │   ├── useXxxQuery.ts            # 读取与列表状态
   │   ├── useXxxMutations.ts        # 写操作与弹窗/表单状态
   │   └── useXxx.ts                 # 组合器，页面入口唯一数据入口
   ├── layout/                       # 页面私有表格、表单弹窗与确认弹窗
   ├── block/                        # 可选：页面内复用交互块
   └── [id]/
       ├── XXXPage.tsx               # → /<name>/:id
       └── XXX.page.ts               # 动态页元数据

对应云函数（与模块同名）：
cloudfunctions/<name>/               # function.config.ts、index.ts、lib/、middleware/、routes/ 与自包含 <name>.contracts.ts（DTO、端点常量与权限码）

公共复用目录（位于模块之外，仅框架底座）：
apps/src/hooks/                      # 全项目公共 Hook
apps/src/services/                   # 全项目公共服务
apps/src/blocks/                     # 本应用复用业务块
packages/blocks/                     # 跨应用与自定义模块复用业务块
packages/register/                   # 约定式扫描、路径推导与聚合注册
packages/contracts/                  # 仅框架级公共契约（ApiBizError、PermissionCode、Tenant 等），不放业务模块契约
packages/database/                   # 仅框架底座表、RLS、RPC、迁移与种子，不放业务模块 SQL
```

### 3.2 注册与加载链路

```mermaid
flowchart TD
    A["main.tsx"] --> B["buildAggregatedRegister(enabledModules)"]
    B --> C["collectModules<br/>@modules/*/*/module.ts"]
    B --> D["collectPages<br/>@modules/*/*/pages/**/*Page.tsx + *.page.ts"]
    C --> E["name / group.key 唯一性校验"]
    D --> F["元数据配对与 path 唯一性校验"]
    E --> G["BuildAppRegister<br/>routes / menuGroups / widgets"]
    F --> G
    G --> H["buildAppRouter<br/>BUILTIN_ROUTES + register.frontend.routes"]
    H --> I["DisplayComponent<br/>AppMeta + Suspense + permissionLoader"]
    I --> J["约定式页面组件（React.lazy 默认导出）"]
```

### 3.3 文件职责

| 文件 | 职责 | 禁止内容 |
| --- | --- | --- |
| `README.md` | 按开源标准 11 章描述模块定位、功能清单、规则状态机、数据模型、端点契约（含公开端点的调用方法与请求/返回参数）、时序、安全说明、异常与开放问题 | 与代码不一致的过时描述、虚构未实施能力、外部项目或历史实现的参考来源 |
| `module.ts` | 默认导出 `defineModule` 结果，声明模块名、数据库 schema、菜单分组、补充路由、小部件与可添加配置项目录 `options` | 接口请求、全局状态写入、DOM 访问等非声明逻辑（启动期 eager 加载）；配置值明文与密钥 |
| `pages/**/XXX.page.ts` | 默认导出 `PageMeta`，声明标题、可选路径覆盖、权限与菜单元数据 | 组件渲染、请求逻辑、内联权限码字符串 |
| `pages/**/XXXPage.tsx` | 默认导出组件 `XXXPage`，用 `AppPage` 组装页面结构，经组合器注入数据与回调 | 内联业务类型、`useQuery`/`useMutation`、直接请求 |
| `pages/hook/`、`layout/`、`block/` | 遵循 `guide-page-module.md` 的数据层与私有展示层约定 | 重复实现全项目公共 Hook、业务块或请求内核 |
| `cloudbaseone.config.ts` | 通过 `enabledModules` 控制自定义模块启停 | 内联模块路由或权限配置 |
| `<name>.contracts.ts` | 命名导出模块 DTO、端点路径常量与 `<Name>Permission`；供模块前端、对应云函数与测试经相对路径引用 | 在 `packages/contracts/` 新增业务文件、建 `contracts/` 单文件子目录或 `index.ts` 纯转发 |
| `services/<name>.service.ts` | 封装本模块全部云函数端点调用，统一经 `@apps/utils` 的 `requestWithTenant` | 在组件内直接 `fetch`/`axios`，持有认证状态或密钥 |
| `database/{schema,migrations,seeds}/` | 本模块业务表、RLS、RPC、增量迁移、权限与菜单种子 | 在 `packages/database/` 追加业务 SQL；迁移文件名与其他模块重复 |
| `cloudfunctions/<name>/` | 本模块 HTTP 云函数，守卫按 `<Name>Permission` 校验，业务数据经 PostgreSQL RPC | 引用其他模块内部实现文件；在前端暴露密钥或跨模块直连表 |

---

## 4. 规则清单与验收标准

本章条目按主题分组，评审与验收时按规则编号引用。

### 4.1 模块声明

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| CM-01 | 必须 | 全部自定义模块 | 在 `modules/<group>/<name>/module.ts` 中经 `defineModule` 默认导出 `ModuleDefinition`，`name` 非空且须与目录名一致 | 存在 `export default defineModule({...})`，`name` 与目录名逐字符相同 |
| CM-02 | 禁止 | `module.ts` | 不得执行请求、定时器、全局状态写入或 DOM 访问等启动副作用 | 文件仅含类型声明、纯数据常量与 `defineModule` 调用 |
| CM-03 | 必须 | 声明 `group` 时 | `group.key` 全项目唯一，`title` 为中文展示名，`order` 为数值 | 与其他模块 `group.key` 无重复，`buildAggregatedRegister` 不抛错 |
| CM-04 | 应当 | 模块能力扩展 | 约定式页面之外的路由放 `routes`，仪表盘展示放 `widgets`，职责分界清晰 | 不在 `module.ts` 中混写页面组件渲染逻辑 |
| CM-05 | 必须 | 模块可添加配置项目录 | 目录在 `module.ts` 的 `options` 字段以静态字面量声明，`key` 匹配 `^[a-z][a-z0-9_]*$` 且全项目唯一；`valueType` 仅取 `string \| number \| select \| multi_select \| text \| secret`，`select` / `multi_select` 须提供 `candidates`，可声明 `defaultValue`；仅作为管理页下拉来源，不由 `cloudbase:init` 自动播种 | `collectModuleOptionsFromDefinitions` 与 `buildOptionCatalog` 校验通过；`pnpm run cloudbase:init` 后 `cbos.system_config` 不含模块目录项，直至在管理页创建后才写入 |

### 4.2 约定式页面与元数据

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| CP-01 | 必须 | 全部约定式页面 | 组件位于 `pages/**/XXXPage.tsx`，组件名为 `XXXPage` 且默认导出，以适配 `React.lazy`；路径仅由目录决定，同一目录只允许一个 `*Page.tsx` | `lazy()` 加载后可直接渲染，无命名导出组件，同一目录无路径冲突 |
| CP-02 | 必须 | 全部约定式页面 | 每个 `XXXPage.tsx` 必须有同目录同前缀的 `XXX.page.ts`（`replace(/Page\.tsx$/, '.page.ts')`）并默认导出 `PageMeta`，`title` 必填 | 缺失元数据时 `collectPages` 不抛出「页面缺少元数据文件」 |
| CP-03 | 必须 | 路由路径 | 路径由 `resolvePagePath` 推导，`[param]` 目录映射为 `:param`；`meta.path` 覆盖时不得与内置路由或其他页面重复 | 启动期不抛出「页面路由重复」，且不与 `BUILTIN_ROUTES` 冲突 |
| CP-04 | 必须 | 权限声明 | 内置页使用 `@packages/contracts` 的 `PermissionCode`，自定义模块使用本模块 `<name>.contracts.ts` 的 `<Name>Permission`，禁止内联权限码字符串 | 所有权限字段均引用 `PermissionCode.*` 或 `<Name>Permission.*`，真实鉴权由后端保证 |
| CP-05 | 必须 | 页面组件 | `use client` 存在时置于 JSDoc 紧邻下方；页面内部遵循 `guide-page-module.md` 的入口、三件套 Hook 与 `layout/` 分层 | `pnpm run lint` 与 `pnpm run typecheck` 通过，入口无直接请求 |
| CP-06 | 应当 | 动态详情页 | 使用 `pages/[param]/XXXPage.tsx` 声明动态段，路由参数经 React Router Hook 读取 | 路径推导结果为 `/<name>/:param` |

### 4.3 补充路由与仪表盘小部件

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| CW-01 | 必须 | `routes` 补充路由 | 每条声明包含 `path`、`title` 与懒加载 `component`，`path` 全项目唯一且不与内置路由重复 | `buildAppRouter` 正常生成路由，启动期无路径冲突 |
| CW-02 | 必须 | `widgets` 小部件 | `id` 全项目唯一，`width` 取 `1 \| 2 \| 3 \| 4`，`height` 取 `1 \| 2 \| 3`，`component` 为动态导入 | 满足 `DashboardWidget` 契约，仪表盘渲染正常且无 `id` 冲突 |
| CW-03 | 禁止 | `routes` 补充路由 | 补充路由组件不得放在 `pages/**/*Page.tsx`，否则会被 `collectPages` 扫描并要求配对 `XXX.page.ts` 或造成路由重复；应置于 `views/` 等非 `pages/` 目录 | 补充路由组件路径不匹配 `@modules/*/*/pages/**/*Page.tsx`，启动期无元数据缺失或路由重复报错 |
| CW-04 | 可以 | 补充路由与小部件 | 按 `permission` 字段限制可见性；`permission` 仍须以后端鉴权为准 | 声明了 `permission` 的路由与小部件执行权限校验 |

### 4.4 启停与冲突处理

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| CE-01 | 必须 | `cloudbaseone.config.ts` | 套件启停通过 `groups` 声明，小模块白名单通过 `enabledModules` 填写模块 `name`；`groups` 为空即纯默认项目，`enabledModules` 留空加载启用套件下全部已发现模块，且其中的小模块必须属于 `groups`，内置功能页不受影响 | 套件与小模块按配置过滤；未启用套件或小模块不在 `groups` 中时启动期抛错 |
| CE-02 | 禁止 | 注册冲突 | 不得依赖去重或静默跳过处理模块名、分组键、路由路径重复与元数据缺失 | 冲突在启动期显式抛错，便于尽早暴露 |
| CE-03 | 必须 | 菜单可见性 | 侧边栏菜单统一从数据库 `cbos.posts(post_type='menu')` 读取，须在菜单管理页登记路径、分组与权限码；`menuGroups`、`isMenu` 仅作元数据，不自动生成侧栏入口 | 模块上线时数据库菜单项已同步配置 |
| CE-04 | 必须 | 下线模块 | 移除 `modules/<group>/<name>/` 目录或从 `enabledModules` 剔除即下线；不得在 `BUILTIN_ROUTES` 或其他手写路由表中残留模块页 | 下线后无死链与启动期扫描报错 |

### 4.5 权限与数据层

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| CD-01 | 必须 | 服务端交互 | 组件内禁止直接 `fetch`/`axios`，禁止 `useEffect` + `useState` 管理异步请求；服务端交互封装为自定义 Hook | 页面与 `layout/`/`block/` 子组件均无请求调用 |
| CD-02 | 必须 | 公共能力复用 | 复用 `@apps/hooks`、`@apps/services`、`@apps/utils`、`@apps/cloudbase`、`@components/*` 与 `@packages/*`；公共 Hook 置于 `apps/src/hooks/`，不在模块内重复实现 | 模块内无等价的通用能力副本 |
| CD-03 | 必须 | 业务块边界 | 跨应用与自定义模块复用的业务块放 `packages/blocks/`，仅本应用复用的放 `apps/src/blocks/`，页面私有块放 `pages/**/block/`；业务块不访问服务层或管理密钥 | 业务块经 props 接收数据与回调，无请求与密钥引用 |
| CD-04 | 必须 | 模块配置值 | 可添加配置项目录在 `module.ts` 的 `options` 字段声明；在 `/options` 管理页先选分类再选未创建配置项，按格式与默认值填写后经 `POST /options/admin/create` 写入 `cbos.system_config`，不改动 `CONFIG_PRESETS`；服务端读 `/options/internal/get`，登录态管理端读 `optionsAdminService.get(key)`；需公开时经 `POST /options/admin/create` 传 `isPublic: true` 或 `POST /options/admin/public-keys` 动态放行非加密键，无需重部署；密钥类配置不在前端声明默认值或候选值（使用方法与示例见 §5.7） | 模块不持有 `OPTIONS_ADMIN_KEY`，动态配置默认仅内部可见，公开键由 `cbos.public_option` 运行时控制 |
| CM-13 | 必须 | 自定义 API 设置 | 业务模块新增自定义 API 时须在 `cloudfunctions/<name>/api-settings.ts` 经 `defineApiSetting` 声明 `method/path/group/auth/permission/rateKind/summary`，冷启动期经 `assertApiSettings` 校验；公开端点走 `/public/*` 与 `*_public_*` 字段白名单 RPC，并登记 `OPEN_API_SETTINGS`；应用凭证写端点走 `/client/*`，强制 scope、幂等键与审核约束；权限码登记 `PermissionCode` 与 `ROLE_PERMISSION_MATRIX` | 声明集合通过 `assertApiSettings` 校验；公开端点出现在 `POST /system/public/openapi` 清单；测试覆盖缺参、越权与限流 |
| CM-14 | 必须 | 文件归属模块 | 基座仅内置 `doc` / `attachment`（`BASE_FILE_MODULES`）；业务模块分类在 `modules/<group>/module.ts` 的 `defineModule` 中经 `fileModules` 声明 `{ key, label, order?, maxBytes?, policy? }`，并在模块 `database/` 迁移或管理端 `POST /service/admin/file-module/sync`（`/uploads` 页「模块管理」弹窗「同步模块声明」）中幂等写入 `cbos.file_module`；`key` 受 `^[a-z][a-z0-9_]{0,31}$` 约束且不得与基座或其他模块重复；`policy.allowedMimes` / `policy.allowedExtensions` 只能是全局媒体白名单的子集，`maxBytes` 不得超过全局上限；运行时可经 `/service/admin/file-module/upsert`（带 `version` CAS）、`/delete`、`/list` 管理启停与策略；前端标签、上传下拉与上传策略统一读 `POST /service/file/modules` 与 `POST /service/file/upload-policy`，声明目录经 `useAppRegister().fileModules` 获取，禁止写死模块键、标签与策略 | 聚合 `fileModules` 通过唯一性校验；模块 SQL 或声明同步后 `/service/file/modules` 返回新增模块与策略；上传与列表按新模块及策略生效（越界策略返回 400）；`defineApiSetting` 同批校验开放清单 |

### 4.5.1 文件归属模块声明示例

```ts
// modules/mall/module.ts
export default defineGroupModule({
    name: 'mall',
    modules: [
        defineModule({
            name: 'product',
            fileModules: [{ key: 'product', label: '商品', order: 2 }],
        }),
    ],
})
```

配套模块 SQL 迁移（按模块 SQL 归属规范置于 `modules/mall/database/`）须幂等写入 `cbos.file_module`：

```sql
INSERT INTO cbos.file_module (tenant_id, module_key, label, sort_order, status)
VALUES (1, 'product', '商品', 2, 1)
ON CONFLICT (tenant_id, module_key) DO NOTHING;
```

### 4.6 类型、导入与风格

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| CT-01 | 必须 | 全部源文件 | TypeScript 严格模式；禁止 `any`；函数显式声明参数与返回类型；结果接口命名 `UseXxx*Result` | 无 `any`、无隐式返回类型 |
| CT-02 | 必须 | 业务类型 | 模块内数据模型与表单数据放 `Xxx.types.ts`；组件 Props 留在组件文件内；禁止重复定义 | 同一类型仅在一处定义 |
| CT-03 | 必须 | 全部源文件 | 导入按 `import-x/order` 排序，组内字母升序不区分大小写，组间无空行；禁止 `eslint-disable` | `pnpm run lint` 通过且无 disable 注释 |
| CT-04 | 必须 | 全部源文件 | 4 空格缩进、单引号、无分号、文件末尾一个空行；布尔字段使用规定前缀 | 格式化检查通过 |
| CT-05 | 必须 | 全部源文件 | 禁止 `as unknown as X` 双重断言，改用类型收窄、数组索引或修正泛型 | 源码无双重断言 |
| CT-06 | 必须 | 导出设计 | 如非必要不新增纯转发 re-export；`index.ts` 模块索引聚合导出除外；约定式入口的默认导出不受此限 | 无仅做转发的空壳导出语句 |

### 4.7 例外与拆分条件

```mermaid
flowchart TD
    A["新增自定义模块"] --> B{"仅需补充路由或小部件？"}
    B -->|是| C["只建 module.ts（CX-01）"]
    B -->|否| D["建 module.ts + pages/XXXPage.tsx + XXX.page.ts"]
    D --> E{"占位页面？"}
    E -->|是| F["不建 hook/ 与 layout/（CX-02）"]
    E -->|否| G["按 guide-page-module.md 组织内部页面模块"]
    G --> H{"满足三件套拆分条件？"}
    H -->|是| I["useXxxQuery + useXxxMutations + useXxx"]
    H -->|否| J["单文件 useXxx.ts"]
```

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| CX-01 | 可以 | 纯声明模块 | 仅提供补充路由或仪表盘小部件时只保留 `module.ts`，可不建 `pages/` | 启动期 `buildAggregatedRegister` 正常聚合 |
| CX-02 | 必须 | 占位页面 | 极简静态页面可不建 `hook/`、`layout/`、`block/`，但仍须有 `XXX.page.ts` | 元数据齐备且 CP-01、CP-02 成立 |
| CX-03 | 可以 | 独立子域 | 与主流程无共享状态的子域查询或表单逻辑拆为独立 Hook，不受组合器强制耦合 | 遵循 `guide-page-module.md` §4.7 |

### 4.8 模块自包含归属与目录约束

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| CM-06 | 必须 | 业务契约 | 模块 DTO、端点常量与 `<Name>Permission` 统一放 `cloudfunctions/<name>/<name>.contracts.ts`（云函数侧自包含），命名导出；模块前端单向引用该契约，文件域契约放 `packages/contracts/file.ts` 并由 `@packages/contracts` 导出 | `packages/contracts/` 无业务模块文件（文件域除外）；根 `cloudfunctions/` 与 `packages/` 不引用 `modules/` |
| CM-07 | 禁止 | 契约目录 | 单文件契约不得建 `contracts/` 子目录与 `index.ts` 纯转发；仅当契约拆成 ≥2 个职责文件时可用 `contracts/` 目录，且引用方直接指向具体文件 | 不出现仅含单文件与 `export *` 的契约目录 |
| CM-08 | 必须 | 权限归属 | 模块权限码在 `<name>.contracts.ts` 定义 `<Name>Permission`，并登记到 `packages/contracts/permission.ts` 的 `PermissionCode` 与 `ROLE_PERMISSION_MATRIX`（权限矩阵唯一事实来源，无数据库权限表） | 权限码纳入 `ALL_PERMISSIONS`，服务端身份解析按矩阵注入 |
| CM-09 | 必须 | 数据库脚本 | 业务表、RLS、RPC、迁移与种子放 `modules/<group>/<name>/database/{schema,migrations,seeds}/`，`packages/database/` 仅保留底座；迁移文件名全项目唯一，通过 CloudBase MCP 按文件名全局升序应用公共库与各模块目录 SQL；基座 SQL 使用 `PG_SCHEMA`（默认 `cbos`），业务模块 SQL 使用模块 `schema`（`defineGroupModule` 与大模块内小模块条目均可声明，优先级小模块 > 大模块 > `PG_SCHEMA` > 默认 `cbos`，未声明、`null`、空串与纯空白逐级回退，非空值须为 `A-Za-z0-9` 且最长 8 位），经 `scripts/pg-schema.ts` 的 `resolveModulePgSchema` 解析 | 公共 `packages/database/` 工作区无业务 SQL；迁移文件名无重复；模块 schema 合法且与基座配置隔离 |
| CM-10 | 必须 | 云函数对应 | 业务云函数留在根 `cloudfunctions/<name>/`，HTTP 路径 `/<name>`，自包含 `<name>.contracts.ts`；模块间只读选项经 `@packages/contracts` 端点常量调用，禁止 import 其他模块内部文件或引用 `modules/` | 云函数与模块同名；根云函数对 `modules/` 引用为零 |
| CM-11 | 必须 | 模块文档 | 每个自定义模块须在 `modules/<group>/<name>/README.md` 提供按开源标准 11 章编写的模块文档，以当前项目生效代码为事实来源，随代码同批更新；公开端点须写明调用方法、请求参数与返回字段；未实施能力须明确标注为未实施或开放问题；禁止编写外部项目或历史实现的参考来源 | 模块根存在 README.md，且端点、表、权限码与代码一致 |
| CM-12 | 必须 | 对外接口 | 需要供小程序等外部程序消费的模块，须提供 `/public/*` 只读 JSON 端点：免会话、仅 `publicGuards` 限流与固定单租户，过滤与字段白名单在 `*_public_*` RPC 强制，禁止暴露 PII、佣金比例、密钥或写操作 | 存在公开路由与对应公开 RPC，测试验证守卫数量与敏感字段不泄漏 |

---

## 5. 模板

以下以 `merchant` 模块为例，使用本仓库路径别名与公共契约，可直接作为新增自定义模块起点。

### 5.1 `modules/mall/merchant/module.ts`

```ts
/**
 * 商户模块声明：定义模块名、菜单分组、补充路由、仪表盘小部件与可添加配置项目录。
 * 复用约定：经 defineModule 声明，由 packages/register 聚合为 moduleOptions，供管理页二级下拉选择。
 * 关键约束：模块名、分组键与配置键全项目唯一；本文件仅声明可添加目录，不自动播种配置值；同步加载，禁止副作用与请求。
 */
import { defineModule } from '@packages/register/define-module'
import type { DashboardWidget } from '@apps/types/dashboard'
import type { FrontendRoute } from '@apps/types/register'
import type { OptionDefinition } from '@packages/contracts'
import type { ModuleDefinition } from '@packages/register/types'

const routes: FrontendRoute[] = [
    {
        path: '/merchant/settings',
        title: '商户设置',
        component: () => import('./views/MerchantSettingsPage'),
    },
]

const widgets: DashboardWidget[] = [
    {
        id: 'merchant_summary',
        title: '商户概览',
        component: () => import('./widgets/MerchantSummary'),
        width: 2,
        height: 1,
    },
]

const options: readonly OptionDefinition[] = [
    {
        key: 'merchant_api_limit',
        group: 'merchant',
        desc: '商户接口限流阈值',
        valueType: 'number',
        defaultValue: '100',
    },
    {
        key: 'merchant_notice',
        group: 'merchant',
        desc: '商户公告文案',
        valueType: 'text',
        defaultValue: '欢迎光临',
    },
    {
        key: 'merchant_theme',
        group: 'merchant',
        desc: '商户主题',
        valueType: 'select',
        defaultValue: 'light',
        candidates: ['light', 'dark'],
    },
    {
        key: 'merchant_channels',
        group: 'merchant',
        desc: '商户启用渠道',
        valueType: 'multi_select',
        defaultValue: 'web',
        candidates: ['web', 'miniapp', 'app'],
    },
]

export default defineModule({
    name: 'merchant',
    group: { key: 'merchant', title: '商户管理', order: 40 },
    routes,
    widgets,
    options,
} satisfies ModuleDefinition)
```

### 5.2 `modules/mall/merchant/pages/Merchant.page.ts`

```ts
/**
 * 商户列表页元数据：声明标题、权限与菜单展示属性。
 * 复用约定：默认导出 PageMeta，由 collectPages 同步收集并与 MerchantPage.tsx 配对。
 * 关键约束：文件名须与组件文件同前缀（去掉 Page 后缀加 .page.ts）；侧边栏菜单仍须在菜单管理页单独登记。
 */
import { MerchantPermission } from '../../merchant.contracts'
import type { PageMeta } from '@packages/register/types'

export default {
    title: '商户列表',
    path: '/merchant',
    group: 'merchant',
    permission: MerchantPermission.READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
```

### 5.3 `modules/mall/merchant/pages/MerchantPage.tsx`

```tsx
/**
 * 商户列表页入口：组装 useMerchant 与页面私有布局。
 * 复用约定：数据与操作回调由组合器统一提供，内部组织遵循 guide-page-module.md。
 * 关键约束：组件命名为 MerchantPage 并默认导出以适配 React.lazy；入口不写请求与业务类型。
 */
'use client'

import { AppAction, AppContent, AppHeader, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { useMerchant } from './hook/useMerchant'
import { MerchantTable } from './layout/MerchantTable'
import type { ReactElement } from 'react'

export default function MerchantPage(): ReactElement {
    const { list, isLoading, openCreate } = useMerchant()

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>商户列表</AppTitle>
                <AppAction>
                    <Button onClick={openCreate}>新建商户</Button>
                </AppAction>
            </AppHeader>
            <AppContent isScrollable>
                <MerchantTable list={list} isLoading={isLoading} />
            </AppContent>
        </AppPage>
    )
}
```

### 5.4 动态详情页

路径由 `resolvePagePath` 从 `[id]` 目录推导为 `/merchant/:id`，与文件名 `MerchantDetailPage.tsx` 无关。

`modules/mall/merchant/pages/[id]/MerchantDetail.page.ts`：

```ts
/**
 * 商户详情页元数据：省略 path 时使用路径推导结果 /merchant/:id。
 * 复用约定：默认导出 PageMeta，由 collectPages 同步收集。
 * 关键约束：动态目录名即路由参数名，权限码取自本模块 merchant.contracts.ts。
 */
import { MerchantPermission } from '../../merchant.contracts'
import type { PageMeta } from '@packages/register/types'

export default {
    title: '商户详情',
    permission: MerchantPermission.READ,
} satisfies PageMeta
```

`modules/mall/merchant/pages/[id]/MerchantDetailPage.tsx`：

```tsx
/**
 * 商户详情页入口：按路由参数加载单条商户数据。
 * 复用约定：参数经 useParams 读取，数据请求与状态封装在 hook/ 下。
 * 关键约束：组件命名为 MerchantDetailPage 并默认导出以适配 React.lazy；禁止在组件内直接请求。
 */
'use client'

import { useParams } from 'react-router'
import { AppContent, AppPage } from '@apps/layouts/AppPage'
import { useMerchantDetail } from './hook/useMerchantDetail'
import type { ReactElement } from 'react'

export default function MerchantDetailPage(): ReactElement {
    const { id } = useParams<{ id: string }>()
    const { detail, isLoading } = useMerchantDetail(id ?? '')

    return (
        <AppPage>
            <AppContent isScrollable>{/* 将 detail 与 isLoading 透传给 layout/ 子组件 */}</AppContent>
        </AppPage>
    )
}
```

### 5.5 补充路由页面（`modules/mall/merchant/views/MerchantSettingsPage.tsx`）

补充路由不经 `XXX.page.ts` 配对，由 `module.ts` 的 `routes` 直接声明；组件放在 `views/` 等非 `pages/` 目录，同样以 `XXXPage` 命名并默认导出以适配 `React.lazy`：

```tsx
/**
 * 商户设置页：通过 module.ts 的 routes 补充注册。
 * 复用约定：默认导出页面组件，数据层沿用 hook/ 三件套。
 * 关键约束：path 不得与约定式页面或内置路由重复，权限以后端鉴权为准。
 */
'use client'

import { AppContent, AppPage } from '@apps/layouts/AppPage'
import type { ReactElement } from 'react'

export default function MerchantSettingsPage(): ReactElement {
    return <AppPage><AppContent>{/* 页面内容 */}</AppContent></AppPage>
}
```

### 5.6 启停配置

在 `cloudbaseone.config.ts` 中按 `groups` 控制套件加载范围、按 `enabledModules` 控制模块白名单；`groups` 为空即纯默认项目，`enabledModules` 留空则加载已启用套件下全部已发现模块：

```ts
export const cloudbaseOneConfig: CloudbaseOneConfig = {
    groups: ['mall'],
    enabledModules: ['merchant'],
    loginMethods: ['email', 'sms', 'google', 'wechat', 'github'],
}
```

### 5.7 模块配置值（options）使用方法与示例

| 项 | 落点 |
| --- | --- |
| 可添加配置项目录声明文件 | `modules/<group>/<name>/module.ts` 的 `options` 字段（范例见 §5.1），汇总于 `useAppRegister().moduleOptions` |
| 配置值写入位置 | PostgreSQL `cbos.system_config`（`tenant_id=1`），不复用旧静态表 `cbos.options` |
| 写入时机与通道 | 在 `/options` 管理页先选分类、再选未创建配置项，按格式填写后经 `POST /options/admin/create` 写入；`pnpm run cloudbase:init` 仅播种 21 项系统预设，不播种模块配置 |
| 系统默认预设 | `cloudfunctions/options/lib/presets.ts` 仅保留 21 项系统预设，模块配置不改动该文件 |

动态配置默认仅内部可见，非加密配置可在创建时或管理页「公开配置」中授权公开；密钥类配置不公开。

#### 5.7.1 在 `module.ts` 声明可添加项目录并在管理页添加

模块可添加配置项写在 `modules/<group>/<name>/module.ts` 的 `options` 字段（完整范例见 §5.1），字段契约如下：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `key` | 是 | 匹配 `^[a-z][a-z0-9_]*$`，长度 1–128，全项目唯一 |
| `group` | 是 | 分类键，如 `merchant`；管理页分类标题取 `menuGroups` 的 `title`，`general` 显示为「基本信息」 |
| `desc` | 是 | 配置项中文说明，作为二级下拉展示文案 |
| `valueType` | 是 | 六类展示格式之一，见下表 |
| `defaultValue` | 否 | 默认值，添加时预填到配置值输入框，用户可修改 |
| `candidates` | 条件必填 | `select` / `multi_select` 须提供候选值列表 |

六类展示格式与契约枚举对应关系：

| 添加时选择的格式 | `valueType` | 表单控件 |
| --- | --- | --- |
| text | `string` | 单行文本输入 |
| number | `number` | 数字输入 |
| 单选 | `select` | 候选值下拉单选 |
| 多选 | `multi_select` | 候选值勾选，值以逗号分隔落库 |
| textarea | `text` | 多行文本输入 |
| 加密类型 | `secret` | 密码输入，AES-256-GCM 加密落库 |

关键约束：配置项键跨模块重复时 `collectModuleOptionsFromDefinitions` 抛错，不静默去重；`secret` 类不在前端目录声明 `defaultValue` 或 `candidates`；目录声明仅决定管理页可选项，不会在初始化时自动写入 `cbos.system_config`。

管理页 `apps/src/pages/Options/` 的添加流程：

1. 由 `buildOptionCatalog(menuGroups, moduleOptions, existingKeys)` 合并系统 21 项预设与各模块 `options`，按 `existingKeys` 逐项过滤已创建配置；某分类下无可添加项时隐藏该分类。
2. 分类下拉仅列出有未创建项的分类（如 `general` 基本信息、`merchant` 商户配置）；选择分类后，配置项下拉仅列出该分类下未创建的配置项。
3. 选择配置项后按 `defaultValue` 预填配置值，并依 `valueType` 渲染对应控件；提交时按候选值与格式校验后调用 `optionsAdminService.create(CreateOptionInput)`，租户由服务端固定为 `default`，无需传 `tenantId`：

```json
{
  "key": "merchant_api_limit",
  "value": "100",
  "group": "merchant",
  "valueType": "number",
  "defaultValue": "100",
  "desc": "商户接口限流阈值"
}
```

已存在键返回 `409 CONFLICT`；创建成功后按 `['options']` 失效缓存，该配置项随即在后续打开的新增下拉中消失。

#### 5.7.2 运行时新增或修改配置

运行时变更（含密钥类配置）不写入 `module.ts`，走管理页 `/options` 或 `POST /options/admin/create`；该接口支持 `encrypt: true` 与 `valueType: 'secret'`（AES-256-GCM 加密落库，管理端只返回固定掩码），需 `config:manage` 权限或 `OPTIONS_ADMIN_KEY` Bearer。

若模块前端确需在运行时声明元数据创建配置，复用 `optionsAdminService.create(input: CreateOptionInput)`：

```ts
/**
 * 商户配置创建示例：声明分组、值类型、默认值与候选值。
 * 复用约定：经 optionsAdminService 与 @apps/utils 统一请求内核注入租户与会话凭据。
 * 关键约束：禁止在前端源码硬编码密钥类明文；管理端写操作需 config:manage 权限。
 */
import { optionsAdminService } from '@apps/services'

export async function createMerchantOption(value: string): Promise<void> {
    await optionsAdminService.create({
        key: 'merchant_api_limit',
        value,
        group: 'merchant',
        valueType: 'number',
        defaultValue: '100',
        desc: '商户接口限流阈值',
    })
}
```

#### 5.7.3 模块前端读取（登录态管理端）

有 `config:manage` 权限时，可经 `optionsAdminService.get(key)` 读取任意配置项；`secret` 配置返回 `******`，明文只能由服务端内部端点获取。服务端交互须封装为 Hook（CD-01）：

```ts
/**
 * 商户配置读取 Hook：按配置键读取管理端配置值。
 * 复用约定：经 optionsAdminService 与 TanStack Query 管理缓存与取消。
 * 关键约束：secret 配置仅返回掩码，明文不得下发前端。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { optionsAdminService } from '@apps/services'

export function useMerchantOption(key: string): {
    value: string | null
    isLoading: boolean
} {
    const query = useQuery({
        queryKey: ['options', 'admin', key, 'detail'],
        queryFn: () => optionsAdminService.get(key),
        enabled: key.length > 0,
    })
    return { value: query.data?.value ?? null, isLoading: query.isLoading }
}
```

#### 5.7.4 公开配置（登录前 / 匿名）

动态配置默认不公开。若模块配置确需在匿名场景读取，可在创建时传 `isPublic: true`，或在 `/options` 管理页「公开配置」弹窗中授权，或调用 `POST /options/admin/public-keys`（`action: 'grant' | 'revoke'`）；白名单存于 PG `cbos.public_option`，仅非加密且启用的配置项可公开，无需修改 `PUBLIC_OPTION_KEYS` 或重新部署 `options` 云函数。模块前端经 `fetchPublicOptions(keys)` 读取；公开端点中的加密键返回 `null`，非白名单键静默忽略（返回值对象中无该键）。

```ts
/**
 * 公开商户配置读取 Hook：批量读取已加入公开白名单的配置。
 * 复用约定：经 fetchPublicOptions 与 TanStack Query 管理缓存，queryKey 按稳定键生成。
 * 关键约束：仅读取非加密白名单键；keys 为空时不发起请求。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { fetchPublicOptions } from '@apps/services'

export function usePublicMerchantOption(key: string): string | null {
    const query = useQuery({
        queryKey: ['options', 'public', key],
        queryFn: () => fetchPublicOptions([key]),
        enabled: key.length > 0,
    })
    return query.data?.[key] ?? null
}
```

现有 `usePublicOptions` 位于 `apps/src/pages/Options/hook/usePublicOptions.ts`，跨模块页面私有 Hook 不建议直接引用，模块内按上述方式复用 `fetchPublicOptions` 封装即可。

#### 5.7.5 模块服务端读取（内部端点）

自定义模块对应的云函数通过 `POST /options/internal/get` 读取配置，`Authorization: Bearer <OPTIONS_ADMIN_KEY>`，可获取 `secret` 解密后的明文；密钥仅存服务端环境变量，禁止写入前端、源码或日志。

```bash
curl -X POST "https://${CLOUDBASE_ENV_ID}.service.tcloudbase.com/options/internal/get" \
  -H "Authorization: Bearer ${OPTIONS_ADMIN_KEY}" \
  -H "Content-Type: application/json" \
  -d '{"key":"merchant_api_limit","tenantId":"default"}'
```

响应采用 V4 四字段包络 `{ code, message, result, requestId }`，业务值在 `result` 中（如 `{ "key": "merchant_api_limit", "value": "100" }`）；配置不存在时返回 `404 NOT_FOUND`。

#### 5.7.6 修改、启停、删除与缓存失效

`optionsAdminService` 提供 `listGrouped`、`get`、`create`、`update(key, value, version)`、`remove(key)`、`toggle(key, version)` 六个方法，均经 CloudBase Auth Bearer 身份调用。`update` 与 `toggle` 必须携带 `version` 做乐观锁 CAS，冲突返回 `409 CONFLICT`；写操作成功后按 `['options']` 失效配置缓存（参照 `apps/src/pages/Options/hook/useOptionsMutations.ts`），若模块自身缓存了配置值，应同步失效对应资源键（如 `['merchant']`）。

### 5.8 模块内部数据层

`pages/` 下的 `.types.ts`、`hook/`、`layout/`、`block/` 直接复用 `guide-page-module.md` 第 5 节模板，`queryKey` 以模块资源名为首元素（如 `['merchant', 'list', page]`），写操作成功后按 `['merchant']` 失效缓存。模块可添加配置项目录在 `module.ts` 的 `options` 声明（见 §5.7），业务代码中不硬编码配置值。

### 5.9 模块契约与数据库归属模板

`cloudfunctions/merchant/merchant.contracts.ts`：

```ts
/**
 * 商户模块契约：声明模块 DTO、端点路径常量与权限码。
 * 复用约定：云函数侧自包含，模块前端单向引用本契约，不建 contracts/ 目录与 index.ts。
 * 关键约束：仅含类型与常量，不引入运行时依赖；权限码由 database/seeds/0001_permissions.sql 写入权限字典。
 */
export const MerchantPermission = {
    READ: 'merchant:read',
    UPDATE: 'merchant:update',
} as const

export const MerchantEndpoint = {
    LIST: '/merchant/merchants/list',
} as const

export interface MerchantItem {
    id: number
    name: string
}
```

`modules/mall/merchant/database/seeds/0001_permissions.sql` 与 `0002_merchant_menu_seed.sql` 分别幂等写入权限字典/管理员角色与 `cbos.posts(post_type='menu')` 菜单项；表与 RPC 放 `database/schema/`，增量更新放 `database/migrations/`，迁移文件名须全局唯一（如 `0032_merchant_domain.sql`）。模块 SQL 渲染使用 `resolveModulePgSchema({ groupName, groupSchema, moduleName, moduleSchema }, env)`：小模块 `schema` 优先，其次大模块 `schema`，留空回退 `PG_SCHEMA`，再留空使用默认 `cbos`；`packages/database/` 基座 SQL 固定使用 `resolvePgSchema(env)`，两者配置项隔离。

#### 5.9.1 模块 schema 声明与解析

`PG_SCHEMA` 是基座专用参数，只控制 `packages/database/` 基座 SQL 的 schema，不与业务模块共用配置项。业务模块 SQL 的 schema 在 `modules/<group>/module.ts` 的模块配置中声明：

| 声明位置 | 字段 | 生效 SQL 目录 | 说明 |
| --- | --- | --- | --- |
| 大模块声明 `defineGroupModule({ ... })` | `schema` | `modules/<group>/database/{schema,migrations,seeds}/` | 大模块级 schema，可省略 |
| 小模块条目（`modules` 数组项或 `defineModule(...)`） | `schema` | `modules/<group>/<name>/database/{schema,migrations,seeds}/` | 覆盖大模块 schema，仅作用于本小模块 |

解析优先级（从高到低）：

1. 小模块 `schema`；
2. 大模块 `schema`；
3. 环境变量 `PG_SCHEMA`；
4. 默认值 `cbos`。

空值处理：未声明、`null`、空串 `''` 与纯空白（如 `'   '`）均视为未设置并逐级回退到下一级；`PG_SCHEMA` 留空时落到默认值 `cbos`。

校验约束：

- 非空的大模块/小模块 schema 经 trim 后须匹配 `^[A-Za-z0-9]{1,8}$`（仅字母与数字，最长 8 位）；
- `defineModule` / `defineGroupModule` 在模块声明构造期即校验并抛错，例如 `[register] 模块 order 的 schema 仅允许 A-Za-z0-9，且长度不超过 8 位`；
- `resolveModulePgSchema` 在解析期再次校验，非法值不会静默回退，错误信息注明来源（`模块 <name> 的 schema`、`大模块 <name> 的 schema` 或 `PG_SCHEMA`）；
- 基座 `PG_SCHEMA` 沿用同一格式规则，非法值由 `resolvePgSchema` 抛出。

声明示例：

```ts
// modules/mall/module.ts
import { defineGroupModule, defineModule } from '@packages/register/define-module'

export default defineGroupModule({
    name: 'mall',
    schema: 'mall',
    modules: [
        { name: 'order', schema: 'ord' },
        defineModule({ name: 'product', schema: 'prod' }),
        { name: 'credit' },
    ],
})
```

SQL 渲染示例（`scripts/pg-schema.ts`）：

```ts
import { renderPgSql, resolveModulePgSchema, resolvePgSchema } from './scripts/pg-schema.ts'

// 基座 SQL：只读 PG_SCHEMA，留空默认 cbos
const baseSql = renderPgSql(baseSqlText, resolvePgSchema())

// 业务模块 SQL：传入 module.ts 中对应的大模块与小模块 schema 声明
const schema = resolveModulePgSchema({
    groupName: 'mall',
    groupSchema: 'mall',
    moduleName: 'order',
    moduleSchema: 'ord',
})
const moduleSql = renderPgSql(moduleSqlText, schema)
```

上例中 `order` 使用 `ord`，`product` 使用 `prod`，未声明 schema 的 `credit` 回退大模块 `mall`；若大模块也未声明 schema，则回退 `PG_SCHEMA`，`PG_SCHEMA` 留空时使用默认值 `cbos`。`packages/database/` 基座 SQL 固定调用 `resolvePgSchema(env)`，不得传入模块 schema；业务模块 SQL 固定调用 `resolveModulePgSchema(options, env)`，两者配置项相互隔离。`quotePgSchema` 与 `renderPgSql` 继续按同一格式规则校验并引用 schema 名。

---

### 5.10 自定义参数与方法速查

本节汇总消费端可配置的自定义参数与服务端方法，均以当前生效代码为准；类型定义位于 `packages/contracts/`，服务端校验位于对应云函数。

#### 5.10.1 模块配置项（options）参数与方法

`modules/<group>/module.ts` 的 `options` 条目声明可添加项目录，字段与 `packages/contracts/options-catalog.ts` 的 `OptionDefinition` 一致：

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `key` | `string` | 是 | 配置键，匹配 `^[a-z][a-z0-9_]*$`，长度 1–128，全项目唯一 |
| `group` | `string` | 是 | 管理页分类键，如 `general`、`image_settings` 或模块 `group.key` |
| `desc` | `string` | 是 | 中文说明，管理页二级下拉与目录展示 |
| `valueType` | `'string' \| 'number' \| 'select' \| 'multi_select' \| 'text' \| 'secret'` | 是 | 值类型与表单控件 |
| `defaultValue` | `string` | 否 | 默认值，添加时预填；`secret` 不声明默认值与候选值 |
| `candidates` | `readonly string[]` | 条件 | `select` / `multi_select` 必须提供 |

配置值写入 `cbos.system_config`，公开读取由 `cbos.public_option` 运行时白名单控制。相关方法：

| 方法 | 路径 | 鉴权 | 请求参数 | 响应 `result` |
| --- | --- | --- | --- | --- |
| POST | `/options/admin/create` | `config:manage` | `{key, value, group?, valueType?, defaultValue?, candidates?, desc?, encrypt?, isPublic?}` | `{option: OptionDto}`；`isPublic: true` 且非加密时同时授权公开 |
| POST | `/options/admin/get` | `config:manage` | `{key}` | `{key, value}`，secret 返回 `******` |
| POST | `/options/admin/update` | `config:manage` | `{key, value?, version}` | `{option: OptionDto}`，version CAS 冲突返回 409 `CONFLICT` |
| POST | `/options/admin/delete` | `config:manage` | `{key}` | `{key}` |
| POST | `/options/admin/toggle` | `config:manage` | `{key, version}` | `{option: OptionDto}` |
| POST | `/options/admin/public-keys` | `config:manage` | `{action: 'list' \| 'grant' \| 'revoke', key?}` | `action=list` 返回 `{keys: string[]}`；授权/撤销返回 `{key, action}` |
| POST | `/options/public/batch` | 公开只读 | `{keys: string[]}`（1–100 无重复） | `{values: Record<string, string \| null>}`，非白名单与加密键不返回明文 |
| POST | `/options/public/catalog` | 公开只读 | `{group?}` | `{items: PublicOptionCatalogItem[]}` |
| POST | `/options/public/schema` | 公开只读 | `{keys?: string[]}` | `{items: PublicOptionSchemaItem[]}` |

约束：`/options/public/*` 仅放行 `cbos.public_option` 中且 `status=1`、`is_encrypted=false` 的键；创建或授权公开无需修改 `PUBLIC_OPTION_KEYS` 或重新部署 `options`。

#### 5.10.2 文件归属模块与上传策略参数

`defineModule.fileModules` 条目与 `POST /service/admin/file-module/upsert|sync` 入参对应 `FileModuleDefinition`：

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `key` | `string` | 是 | 模块键，匹配 `^[a-z][a-z0-9_]{0,31}$`，全项目/租户唯一 |
| `label` | `string` | 是 | 展示名称，长度 1–64 |
| `order` | `number` | 否 | 排序，非负整数，默认 0 |
| `maxBytes` | `number \| null` | 否 | 模块大小上限，须 `> 0` 且不超过全局 `MAX_UPLOAD_BYTES`（10MB） |
| `policy.allowedMimes` | `readonly string[]` | 否 | 允许的 MIME 子集，只能落在 `ALLOWED_UPLOAD_MIMES` 内 |
| `policy.allowedExtensions` | `readonly string[]` | 否 | 允许的扩展名子集，只能落在 `ALLOWED_UPLOAD_EXTENSIONS` 内 |

全局上传白名单：图片 `image/jpeg|png|gif|bmp|webp`、视频 `video/mp4|webm|ogg`、文档 `application/pdf|msword|vnd.ms-excel|vnd.ms-powerpoint|openxmlformats-officedocument.*`（扩展名 `pdf/doc/docx/xls/xlsx/ppt/pptx`）。模块策略与全局策略取交集、大小取较小值，模块不得放宽全局限制；运行时权威目录为 `cbos.file_module`（含 `policy`、`source`、`version` 列）。

| 方法 | 路径 | 鉴权 | 请求参数 | 响应 `result` |
| --- | --- | --- | --- | --- |
| POST | `/service/file/modules` | 公开只读 | 空对象 | `{items: FileModuleOption[]}`（已启用目录，含 `policy`） |
| POST | `/service/file/upload-policy` | 公开只读 | `{module?}` | `FileUploadPolicy`：`{maxBytes, allowedMimes, allowedExtensions, maxPresignExpirySeconds, imageProcessOptionKeys, module?}`；未知模块返回 400 `INVALID_MODULE` |
| POST | `/service/file/upload-token` | `file:manage` | `{module, md5, ext, sizeBytes?}` | `{fileKey, uploadUrl, token, ext}`；校验模块启用、扩展名与大小策略 |
| POST | `/service/file/record` | `file:manage` | `{fileName, mimeType, sizeBytes, fileUrl, storagePath, storageName?, md5?, module?}` | `FileItem`；`module` 缺省 `attachment`；服务端按模块策略与魔数/ZIP/文件尾核验 |
| POST | `/service/admin/file-module/list` | `file:manage` | 空对象 | `{items: FileModuleAdminItem[]}`（含停用项、`source`、`version`） |
| POST | `/service/admin/file-module/upsert` | `file:manage` | `{key, label, order?, status?: 0\|1, maxBytes?, policy?, version?}` | `{item: FileModuleAdminItem}`；带 `version` 做 CAS，冲突返回 409 `CONFLICT` |
| POST | `/service/admin/file-module/delete` | `file:manage` | `{key}` | `{key}`；存在文件引用返回 409 `FILE_REFERENCED` |
| POST | `/service/admin/file-module/sync` | `file:manage` | `{modules: FileModuleDefinition[]}` | `{inserted, skipped}`；仅插入缺失目录，不覆盖已有配置 |

策略错误码：模块未启用 `INVALID_MODULE`（400）、类型不在模块策略内 `MEDIA_TYPE_UNSUPPORTED`（400）、大小越界 `INVALID_SIZE` / `MEDIA_VERIFY_FAILED`（400）、策略格式非法 `PARAMS_INVALID`（400）。前端统一经 `useFileModules()`、`useUploadPolicy(module)`、`fileService.modules/uploadPolicy/uploadToken/record` 消费，不写死模块键、标签或策略。

#### 5.10.3 自定义内容类型参数与方法

业务模块在自身 `database/migrations/` 幂等写入 `cbos.post_type(tenant_id, type_key, definition)`，`definition` 为 `PostTypeDefinition` JSON：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `key` | `string` | 与 `type_key` 一致，匹配 `^[a-z][a-z0-9_]{0,63}$`，不得占用 `menu`/`revision` 保留键 |
| `labels` | `{singular, plural, menuName}` | 三项展示名称均非空 |
| `isPublic` | `boolean` | 是否经 `/content/public/post-types` 下发 |
| `showUi` | `boolean` | 是否在管理端类型列表展示 |
| `supports` | `readonly PostSupport[]` | `title` / `editor` / `excerpt` / `thumbnail` / `custom-fields` / `page-attributes` |
| `taxonomies` | `readonly string[]` | 关联分类法名称 |
| `capabilities` | `{read, update}` | `content:read` / `content:update` 权限码 |
| `rewriteSlug?` / `metaKeys?` | `string` / `readonly string[]` | 可选元数据 |

方法：`POST /content/admin/post-types`（`content:read`，返回内置与 DB 合并后的全量定义）、`POST /content/public/post-types`（公开只读，仅 `isPublic` 项）；所有内容读写端点先校验 `postType` 已注册，未注册返回 400 `PARAMS_INVALID`（文案「内容类型未注册」）。前端列表路由为 `/content/type/:postType`，编辑页为 `/content/post/{publicId}?postType=<key>`。

#### 5.10.4 自定义 API 设置参数与方法

业务云函数在 `cloudfunctions/<name>/api-settings.ts` 经 `defineApiSetting` 声明 `ApiSetting`，冷启动期调用 `assertApiSettings` 校验：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `method` | `'POST' \| 'GET' \| 'DELETE'` | 端点方法 |
| `path` | `string` | 端点相对路径，匹配 `^\/(?!.*\.\.)[A-Za-z0-9/_:-]{1,200}$` |
| `group` | `ApiGroup` | `service` / `options` / `content` / `auth` / `system` / `modules`，决定网关前缀 |
| `auth` | `'public' \| 'session' \| 'app' \| 'internal'` | 鉴权模式；`public` 禁止声明 `permission`，`session` 必须声明 `permission` |
| `permission?` | `PermissionCodeValue` | 权限码，登记于 `packages/contracts/permission.ts` |
| `rateKind` | `'public' \| 'read' \| 'write' \| 'upload' \| 'token' \| 'export'` | 限流档位，默认取 `API_RATE_PRESETS` |
| `rateLimit?` | `{points: number, durationSeconds: number}` | 自定义限流，须为正安全整数 |
| `isOpen?` | `boolean` | 仅 `auth: 'public'` 可设 `true`，纳入开放清单 |
| `summary` | `string` | 端点说明，用于开放清单展示 |

方法：`POST /system/public/openapi` 与 `POST /auth/public/permissions` 分别下发 `{endpoints: PublicApiEndpoint[]}` 与当前身份权限/开放端点清单；`OPEN_API_SETTINGS` 是开放端点唯一事实来源，`PUBLIC_API_ENDPOINTS` 由其 `isOpen` 项派生。业务自定义 API 的公开只读端点放在业务云函数 `/public/*` 并遵循字段白名单 RPC，受控写入放在 `/client/*` 并强制应用凭证、幂等键与审核约束。

## 6. 验收核对清单

新增自定义模块提交前逐项核对，任一条「必须 / 禁止」未通过不得合并：

| 序号 | 核对项 | 对应规则 |
| --- | --- | --- |
| 1 | `module.ts` 默认导出 `defineModule`，`name` 与目录名一致，无启动副作用；可添加配置项目录在 `options` 字段声明且含 `defaultValue` / `candidates` | CM-01、CM-02、CM-04、CM-05 |
| 2 | 模块名、菜单分组键、小部件 `id` 全项目唯一；`buildAggregatedRegister` 无冲突抛错 | CM-01、CM-03、CW-02、CE-02 |
| 3 | 每个 `XXXPage.tsx` 默认导出组件 `XXXPage`，并有同目录同前缀 `XXX.page.ts` 默认导出 `PageMeta`，`title` 必填 | CP-01、CP-02 |
| 4 | 路径推导或 `meta.path` 覆盖结果唯一，动态目录 `[param]` 映射为 `:param`，不与内置路由冲突 | CP-03、CP-06、CW-01、CE-04 |
| 5 | 权限码引用 `PermissionCode`，数据库菜单项已同步登记，未依赖 `menuGroups` / `isMenu` 自动生成侧栏 | CP-04、CE-03 |
| 6 | 补充路由与仪表盘小部件满足 `FrontendRoute` 与 `DashboardWidget` 契约，补充路由组件不在 `pages/**/*Page.tsx` | CW-01 ~ CW-04 |
| 7 | `enabledModules` 配置正确，内部页面模块遵循 `guide-page-module.md` 的分层与 Hook 约定 | CE-01、CP-05、CD-01 |
| 8 | 公共能力经别名复用，业务块边界清晰，可添加配置项目录在 `module.ts` 声明、配置值经管理页二级下拉写入 `cbos.system_config`，无密钥硬编码 | CD-02 ~ CD-04、CM-05 |
| 9 | 首行 3–8 行中文 JSDoc、`'use client'` 紧随其后；无 `any`、双重断言、`eslint-disable` 与纯转发 re-export | CT-01 ~ CT-06 |
| 10 | `pnpm run lint`、`pnpm run typecheck`、`pnpm run test`、`pnpm run build` 通过 | CT-03、CT-04 |
| 11 | 契约位于云函数侧 `<name>.contracts.ts`、权限码位于 `<Name>Permission`、SQL 位于 `database/`，公共 `packages/contracts` 与 `packages/database` 无业务文件（文件域契约与底座 SQL 除外）；对应云函数与模块同名且根级对 `modules/` 零引用 | CM-06 ~ CM-10、CT-06 |
| 12 | `README.md` 按 11 章开源标准编写且与生效代码一致，公开端点含调用方法与请求/返回参数，无外部参考来源，未实施能力已标注；对外公开 `/public/*` 端点与公开 RPC 通过守卫及白名单测试 | CM-11、CM-12 |
