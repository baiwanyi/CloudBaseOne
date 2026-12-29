# 页面模块结构与编写规范

| 项 | 值 |
| --- | --- |
| 状态 | 生效 |
| 版本 | 1.1.0 |
| 日期 | 2026-12-24 |
| 适用范围 | `apps/src/pages/` 下新增的页面模块（入口、数据层、私有布局）及 `block` / `layout` 职责边界；存量页面按第 1.4 节例外处理 |
| 需求等级 | RFC 2119：必须（MUST）、禁止（MUST NOT）、应当（SHOULD）、可以（MAY） |

---

## 目录

- [1. 概述](#1-概述)
- [2. 术语与格式约定](#2-术语与格式约定)
- [3. 文件结构与职责](#3-文件结构与职责)
- [4. 规则清单与验收标准](#4-规则清单与验收标准)
- [5. 示例](#5-示例)
- [6. 验收核对清单](#6-验收核对清单)

---

## 1. 概述

### 1.1 目标读者与用途

| 项 | 说明 |
| --- | --- |
| 目标读者 | 在 `cloudbaseone` 中开发前端页面的工程师与 AI 辅助编码工具 |
| 用途 | 统一页面模块的文件组织、数据层、布局与业务块职责边界、命名与缓存约定，使新增页面具备一致的可读性与可维护性 |
| 使用方式 | 新建页面时按第 3 节建立目录、按第 4 节逐条落实、按第 6 节核对验收；代码评审以规则编号引用条目 |

### 1.2 需求等级约定

| 等级 | 含义 | 验收处理 |
| --- | --- | --- |
| 必须 / 禁止 | MUST / MUST NOT，强制约束 | 不满足即判定为不合规，不得合并 |
| 应当 | SHOULD，推荐采用 | 偏离时须在评审中说明理由 |
| 可以 | MAY，可选组织方式 | 由实现者按页面复杂度决定 |

### 1.3 适用范围与优先级

本规范适用于 `cloudbaseone` 新增页面模块。规则冲突时按以下顺序裁决，序号越小优先级越高：

1. 安全红线与全局强制规范（源文件头部文档注释、导入顺序、禁止 `any`、禁止双重断言、禁止 `eslint-disable`）。
2. 本规范第 4 节标记为「必须 / 禁止」的条目。
3. 本仓库现有代码实现（路径别名、公共 Hook 签名、服务层接口、页面入口默认导出契约）。
4. 本规范标记为「应当 / 可以」的条目。

文档与代码冲突时，以代码实际实现为事实来源，并同步修订本文档。

### 1.4 例外情况

| 场景 | 例外内容 |
| --- | --- |
| 占位页面 | 仅展示静态提示的极简页面只保留 `XxxPage.tsx`，不建 `hook/`、`layout/` 与 `block/` |
| 简单 CRUD | 单文件 `< 150` 行且仅 1 组业务逻辑时，允许只写 `useXxx.ts` |
| 非 CRUD 特殊页面 | 可不适用 `DataTable`，但仍须遵循文件夹结构、Hook 提取与公共 `Dialog` |
| 存量单文件 Hook | 既有 `Auth/hook/`、`Content/hook/`、`Logging/hook/` 等单文件实现不强制批量迁移，其目录层级已符合约定；`Options/hook/` 已按三件套重构，可作新增页面参照；新增页面一律使用 `hook/` |
| 独立子域 Hook | 与主流程无共享状态的查询或表单逻辑可单独成文件，无须并入组合器 |

---

## 2. 术语与格式约定

### 2.1 术语表

| 术语 | 定义 |
| --- | --- |
| Query Hook | `useXxxQuery.ts`，只负责读取类请求与分页、搜索、筛选状态 |
| Mutations Hook | `useXxxMutations.ts`，负责写操作、弹窗与表单状态、操作回调 |
| 组合器 | `useXxx.ts`，调用 Query Hook 与 Mutations Hook 并合并返回统一接口，页面入口只依赖它 |
| 子域 Hook | 服务于独立弹窗或局部流程的附加 Hook，如 `useXxxSubData.ts` |
| 页面私有布局 | `pages/Xxx/layout/`，承载页面专属表格、表单与对话框子组件，由入口经 props 注入数据与回调 |
| 页面私有业务块 | `pages/Xxx/block/`，承载页面内被多个 `layout/` 子组件或入口复用的交互块，经 props 接收数据与回调 |
| 布局层 | `layout / layouts`，承担应用或路由级结构（外壳、导航、页级容器、head 元信息、全局挂载项与 Context/Provider），由路由或启动入口引用 |
| 业务块 | `block / blocks`，组合基础组件形成固定交互范式，经 props 接收数据与回调；跨应用与自定义模块复用置于 `packages/blocks/`，本应用复用置于 `apps/src/blocks/` |
| 资源键 | `queryKey` 的首元素，对应业务资源名（如 `options`、`content`），用于写操作后的缓存失效 |
| 业务类型 | 数据模型与表单数据结构，统一置于 `Xxx.types.ts` |

### 2.2 命名格式

| 对象 | 格式 | 示例 |
| --- | --- | --- |
| 目录 | `pages/XxxModule/hook/` | `pages/Options/hook/` |
| 入口文件 | `XxxPage.tsx` | `OptionsPage.tsx`、`DashboardPage.tsx` |
| 页面入口组件 | `XxxPage`，默认导出 | `OptionsPage`、`DashboardPage`、`NotFoundPage` |
| 三件套文件 | `useXxxQuery.ts`、`useXxxMutations.ts`、`useXxx.ts` | `useOptionsQuery.ts`、`useOptionsMutations.ts`、`useOptions.ts` |
| Hook 函数 | `use` + 模块/功能名，命名导出 | `export const useOptions = ...` |
| 结果接口 | `Use` + Hook 名 + `Result` | `UseOptionsQueryResult`、`UseOptionsMutationsResult`、`UseOptionsResult` |
| 参数接口 | `Use` + Hook 名 + `Params` | `UseXxxQueryParams` |
| 页面私有子组件 | `layout/XxxTable.tsx`、`layout/XxxCreateEdit.tsx`、`layout/XxxDeleteConfirm.tsx`，命名导出 | `Options/layout/OptionsTable.tsx` |
| 页面私有业务块 | `block/XxxActionBar.tsx`、`block/XxxStatusTag.tsx`，命名导出，Props 命名为 `XxxProps` | `XxxActionBar.tsx` |
| 业务块 | `XxxDialog.tsx`、`XxxButton.tsx`，命名导出，Props 命名为 `XxxProps` | `AccountSettingsDialog.tsx`、`DeleteConfirmButton.tsx` |
| 事件回调 | `handle` + 动作；JSX 属性 `on` + 动作 | `handleSubmit`、`onSubmit={handleSubmit}` |
| 布尔字段 | `is` / `has` / `should` / `can` / `did` / `will` 前缀 | `isPending`、`isDeleting`、`isOpen` |
| 汇总等待态 | `isPending`（创建/更新）、`isDeleting`（删除） | `isPending: createMutation.isPending \|\| updateMutation.isPending` |
| 缓存键 | `[resource, ...params, 'list' \| 'detail']` | `['xxx', 'list', page, searchText]` |

### 2.3 代码格式

| 项 | 约定 |
| --- | --- |
| 文件头 | 物理首行为 3–8 行纯中文 JSDoc，覆盖职责、复用约定、关键约束；紧邻其下为 `'use client'`，中间不留空行 |
| 缩进 | 4 个空格，禁止 Tab |
| 字符串与语句 | 单引号，语句末尾不加分号，文件末尾保留一个空行 |
| 导出 | 页面入口组件默认导出以适配 `lazy()`；其余模块、Hook、子组件与业务块一律命名导出，禁止默认导出 |
| 导入顺序 | builtin → external → internal（`@apps/**` 等）→ sibling → index → type；组内字母升序不区分大小写；组间无空行 |
| 路径别名 | `@apps/*`、`@components/*`、`@modules/*`、`@packages/*`；无 `@shared/*` |
| 类型断言 | 禁止 `as unknown as X` 双重断言，使用类型收窄或修正泛型 |
| 注释开关 | 禁止 `eslint-disable` 系列注释 |

---

## 3. 文件结构与职责

### 3.1 标准目录

```text
pages/XxxModule/
├── XxxPage.tsx                  # 组装层：默认导出 XxxPage，调用 useXxx 并拼装页面结构与子组件
├── XxxModule.types.ts           # 业务类型（数据模型、表单数据、工具常量）
├── layout/                      # 页面私有布局：表格、表单弹窗、确认弹窗（命名导出）
│   ├── XxxModuleListTable.tsx
│   ├── XxxModuleCreateEdit.tsx
│   └── XxxModuleDeleteConfirm.tsx
├── block/                       # 页面私有业务块：跨 layout 子组件复用的交互块（命名导出）
│   └── XxxModuleActionBar.tsx
└── hook/
    ├── useXxxQuery.ts           # 读取与列表状态
    ├── useXxxMutations.ts       # 写操作与弹窗/表单状态
    ├── useXxx.ts                # 组合器，页面唯一导入入口
    └── useXxxSubData.ts         # 可选：独立子域 Hook

公共复用目录（位于页面模块之外）：
apps/src/layouts/                # 应用级布局、导航结构与全局 Provider
apps/src/blocks/                 # 本应用复用的业务块
packages/blocks/                 # 跨应用与自定义模块复用的业务块
```

### 3.2 模块调用关系

```mermaid
flowchart TD
    P["XxxPage.tsx 组装层"] -->|"仅导入 useXxx"| C["useXxx.ts 组合器"]
    P -->|"props 注入数据与回调"| L["layout/ 页面私有子组件"]
    P -->|"props 注入数据与回调"| PB["block/ 页面私有业务块"]
    L -->|"复用页面私有业务块"| PB
    P -->|"复用公共业务块"| B["@apps/blocks/* 或 @packages/blocks/*"]
    C --> Q["useXxxQuery.ts<br/>useQuery + 分页/搜索/筛选"]
    C --> M["useXxxMutations.ts<br/>useMutation + useFormDialog + 回调"]
    Q --> S["@apps/services 或 apiClient"]
    M --> S
    M -->|"invalidateQueries([resource])"| Q
    Q --> T["Xxx.types.ts"]
    M --> T
```

### 3.3 文件职责

| 文件 | 职责 | 禁止内容 |
| --- | --- | --- |
| `XxxPage.tsx` | 默认导出 `XxxPage`，解构组合器返回值，拼装 `AppPage` 并向 `layout/` 子组件与业务块透传数据与回调 | 业务类型内联、`useQuery`/`useMutation`、直接请求、复杂展示结构内联 |
| `Xxx.types.ts` | 页面级共享业务类型（数据模型、表单数据、编辑态） | 组件 Props 定义、请求逻辑 |
| `layout/` | 页面私有表格、表单与对话框子组件，命名导出，经 props 接收数据与回调 | `useQuery`/`useMutation`、服务层调用、重复定义业务类型 |
| `block/`（页面私有） | 页面内被多个 `layout/` 子组件或入口复用的交互块，命名导出，经 props 接收数据与回调 | `useQuery`/`useMutation`、服务层调用、持有页面级业务状态 |
| 公共 `block / blocks` | 组合基础组件形成可复用 UI 业务块，经 props 接收数据与回调；本应用置于 `@apps/blocks/*`，跨应用与模块置于 `@packages/blocks/*` | 绑定特定路由、持有全局 Provider、直接访问服务层或数据库 |
| `useXxxQuery.ts` | 只读请求、分页与搜索筛选状态、空值兜底、总页数计算 | `useMutation`、`useQueryClient`、写操作 |
| `useXxxMutations.ts` | 增删改与启停/排序请求、弹窗与表单状态、输入校验、操作回调、等待态汇总 | 读取类 `useQuery`、直接渲染 JSX |
| `useXxx.ts` | 组合两个子 Hook 并合并返回；仅在需要跨 Hook 协调时补充逻辑 | 重复的字段声明、独立 API 请求 |

---

## 4. 规则清单与验收标准

本章条目按主题分组，评审与验收时按规则编号引用。

### 4.1 结构与分层

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| H-01 | 必须 | 所有新增 CRUD 页面 | 使用文件夹结构，页面私有数据逻辑置于 `hook/` 下，私有子组件置于 `layout/` 下，页面内复用交互块按需置于 `block/` 下，禁止单文件页面；全项目公共 Hook 置于 `apps/src/hooks/` | `pages/Xxx/` 含 `XxxPage.tsx`、`Xxx.types.ts`、`hook/`、`layout/`，按需含 `block/` |
| H-02 | 必须 | 满足 S-01 的页面 | 拆分为 `useXxxQuery.ts`、`useXxxMutations.ts`、`useXxx.ts` 三文件，各司其职 | 三文件齐备；子 Hook 不互相导入，仅由组合器调用 |
| H-03 | 必须 | 全部页面模块文件 | 首行 3–8 行纯中文 JSDoc（职责/复用约定/关键约束），紧邻其下为 `'use client'`，中间不留空行 | 文件物理首行为 `/**`，第 2 行指令紧随注释末尾 |
| H-04 | 必须 | 全部 hooks 文件 | 命名导出一个主 Hook，禁止默认导出 | 存在 `export const useXxx...` 或 `export function useXxx...`；无 `export default` |
| H-05 | 必须 | 全部页面 | 服务端数据交互封装为自定义 Hook；禁止组件内直接 `fetch`/`axios`，禁止 `useEffect` + `useState` 管理异步请求 | `XxxPage.tsx` 与 `layout/`、`block/` 子组件无请求调用与异步 state 副作用 |

### 4.2 Query Hook

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| Q-01 | 必须 | `useXxxQuery` | 只封装读取类请求与列表状态（分页、搜索、筛选），不含写操作 | 文件内无 `useMutation`、`useQueryClient` |
| Q-02 | 必须 | `useXxxQuery` | 使用 `usePagination(initialPage = 1, pageSize = 20)` 管理分页，由调用方传入 `pageSize`、不读取业务配置；搜索或筛选条件变更时调用 `reset()` 回到第 1 页 | `page`/`setPage`/`getTotalPages` 来自公共 Hook；`setSearchText` 包装函数同时调用 `reset()` |
| Q-03 | 必须 | 所有 `useQuery` | `queryKey` 按 `[resource, ...params, 'list' \| 'detail']` 命名，首元素为资源名，与 Mutation 失效前缀一致 | 缓存键格式一致；写操作按 `[resource]` 失效可命中 |
| Q-04 | 必须 | 列表 Query | 列表返回空值兜底为 `[]`，总页数由 `getTotalPages(total ?? 0)` 计算 | `list` 永不为 `undefined`；`totalPages >= 1` |
| Q-05 | 必须 | 列表页面 | 后端分页，请求携带 `page` 与 `pageSize`；禁止 `.slice()` 客户端分页 | 请求参数含分页字段；源码无客户端切片分页 |
| Q-06 | 必须 | 模块有独立 service 时 | 经 `@apps/services` 调用；无独立 service 时直接用 `apiClient` 并校验响应成功标志 | 不存在未经校验直接返回响应体的读取逻辑 |

### 4.3 Mutations Hook

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| M-01 | 必须 | `useXxxMutations` | 每个写操作一个 `useMutation`，覆盖创建、更新、删除及启停/排序等局部更新；删除确认可复用 `useDeleteConfirm` | 每个 `mutationFn` 只对应单一业务动作 |
| M-02 | 必须 | 所有 `useMutation` | `onSuccess` 中先 `invalidateQueries({ queryKey: [resource] })`，再关闭弹窗或清空 `deleteTarget`，并提示成功 | 每个写操作成功后缓存均被失效，界面状态归位 |
| M-03 | 必须 | 所有 `useMutation` | `onError` 必须向用户展示错误，禁止静默吞错或把不同异常伪装为同一错误；使用 `error instanceof Error ? error.message : '操作失败'` 配合 `@components/ui/toast` 的 `toast.add` | 存在错误处理分支且保留原始错误信息；无空 `catch` |
| M-04 | 必须 | CRUD 表单弹窗 | 复用 `useFormDialog<TItem, TForm>(initialForm, mapItemToForm)` 管理 `isOpen`/`editingItem`/`formData`/`openCreate`/`openEdit`/`close` | 不重复实现等价弹窗状态机 |
| M-05 | 必须 | 表单提交 | `handleSubmit` 先校验必填项，再按 `editingItem` 分流至更新或创建 | 非法输入有明确提示且不发请求；新建/编辑分流正确 |
| M-06 | 必须 | 对外回调 | 事件处理方法以 `handle` 开头，JSX 传递属性以 `on` 开头 | 回调名称符合前缀约定 |
| M-07 | 必须 | `useXxxMutations` 返回 | 汇总暴露 `isPending`、`isDeleting` 等等待态 | 等待态由各 mutation 的 `isPending` 组合，供按钮禁用与加载态使用 |

### 4.4 组合器与页面入口

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| C-01 | 必须 | 拆分后的页面 | 提供 `useXxx.ts`，调用 `useXxxQuery()` 与 `useXxxMutations()` 并合并返回，不新增业务逻辑 | 组合器主体为 `return { ...query, ...mutations }` |
| C-02 | 必须 | 组合器返回类型 | 用 `&` 或 `extends` 组合子 Hook 结果类型，禁止逐字段重复抄写 | `export type UseXxxResult = UseXxxQueryResult & UseXxxMutationsResult` |
| C-03 | 应当 | 需跨 Hook 协调时 | 在组合器内补充协调逻辑并扩展返回类型，保持子 Hook 独立可复用 | 子 Hook 不承担另一个子 Hook 的职责 |
| C-04 | 必须 | `XxxPage.tsx` | 默认导出 `XxxPage`；仅从 `./hook/useXxx` 导入组合器并解构，透传给表格与弹窗；禁止内联业务类型 | 入口为 `export default function XxxPage`；无 `useQuery`/`useMutation`、无业务 `interface` |

### 4.5 布局与业务块

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| L-01 | 必须 | `layout / layouts` | 承担应用或路由级结构职责：外壳、导航、页级容器、head 元信息、全局挂载项与 Context/Provider，由路由或启动入口直接引用并持有全局上下文 | 布局层不含可独立复用的交互业务块，不接收页面表单数据与操作回调 |
| L-02 | 必须 | `pages/Xxx/layout/` | 页面专属表格、表单弹窗与确认弹窗置于此目录，命名导出；数据与操作回调由 `XxxPage.tsx` 经 props 注入，Props 接口留在组件文件内 | 私有 layout 子组件无 `useQuery`/`useMutation`、无服务层调用、无重复业务类型定义 |
| L-03 | 必须 | `block / blocks` | 组合多个基础组件形成固定交互范式，通过 props 接收数据与回调；跨应用与自定义模块复用的放 `packages/blocks/`，仅本应用复用的放 `apps/src/blocks/` | 业务块不绑定特定路由、不持有全局 Provider、不直接访问服务层或管理密钥 |
| L-04 | 应当 | 页面模块组装 | 页面级 UI 按表格、表单弹窗、删除确认拆分至 `layout/`，页面内复用交互块拆至 `block/`；跨页面公共交互范式（删除确认、加载更多、空态、错误提示）优先复用 `@packages/blocks/*` 与 `@apps/blocks/*` | 不在 `XxxPage.tsx` 内联复杂展示结构；同类交互不重复实现 |
| L-05 | 必须 | `pages/Xxx/block/` | 页面内被多个 `layout/` 子组件或入口复用的交互块置于此目录，命名导出，经 props 接收数据与回调；禁止直接调用服务层、`useQuery`/`useMutation` 或持有页面级业务状态；跨页面复用时上移至 `@apps/blocks/*` 或 `@packages/blocks/*` | 页面私有 block 无请求调用与页面级状态；跨页面复用块不滞留于页面目录 |
| L-06 | 必须 | 页面主体区错误展示 | 页面级读取/操作错误必须合并为单一 `pageMessage`，置于 `AppHeader` 之后、`AppContent` 之前，以 `<AppMessage title={pageMessage} variant="destructive" />` 显示；禁止在 `AppContent` 内使用 `<p className="... text-destructive">` 等裸段落展示页面级错误；弹窗内与表单字段级错误沿用各自内联展示 | 页面入口无 `text-destructive` 裸段落，页面级错误统一由 `AppMessage` 承载（依据：`apps/src/pages/Options/OptionsPage.tsx:58`） |

### 4.6 类型、导入与风格

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| T-01 | 必须 | 全部 hooks 文件 | TypeScript 严格模式；禁止 `any`；函数显式声明参数与返回类型；结果接口命名 `UseXxx*Result` | 无 `any`、无隐式返回类型 |
| T-02 | 必须 | 业务类型 | 数据模型与表单数据放 `Xxx.types.ts`；组件 Props 留在组件文件内；禁止重复定义 | 同一类型仅在一处定义 |
| T-03 | 必须 | 全部源文件 | 导入按 `import-x/order` 排序，组内字母升序不区分大小写，组间无空行；禁止 `eslint-disable` | `pnpm run lint` 通过且无 disable 注释 |
| T-04 | 必须 | 全部源文件 | 4 空格缩进、单引号、无分号、文件末尾一个空行；布尔字段使用规定前缀 | 格式化检查通过 |
| T-05 | 必须 | 全部源文件 | 禁止 `as unknown as X` 双重断言，改用类型收窄、数组索引或修正泛型 | 源码无双重断言 |
| T-06 | 必须 | 导出设计 | 如非必要不新增纯转发 re-export；`index.ts` 模块索引聚合导出除外 | 无仅做转发的空壳导出语句 |

### 4.7 拆分条件与例外

```mermaid
flowchart TD
    A["新页面"] --> B{"占位页面？"}
    B -->|是| C["仅 XxxPage.tsx（S-03）"]
    B -->|否| D{"满足 S-01 任一条件？"}
    D -->|否| E["单文件 useXxx.ts（S-02）"]
    D -->|是| F["useXxxQuery + useXxxMutations + useXxx（H-02）"]
    F --> G{"存在独立子域逻辑？"}
    G -->|是| H["另建子域 Hook（S-05）"]
    G -->|否| I["完成"]
```

| ID | 等级 | 适用范围 | 具体要求 | 验收标准 |
| --- | --- | --- | --- | --- |
| S-01 | 必须 | 单文件向三件套升级 | 满足任一条件即拆分：文件 `> 150` 行且管理 `>= 2` 组独立逻辑；`>= 2` 组语义独立的 mutation；`> 3` 个可独立使用的 `useQuery`；`>= 2` 组独立状态/弹窗 | 按四项条件逐条核对，命中任一项即采用三件套 |
| S-02 | 可以 | 简单 CRUD | `< 150` 行且仅 1 组业务逻辑时可保留单文件 `useXxx.ts` | 单文件仍完整覆盖读取、变更、状态、操作回调四职责 |
| S-03 | 必须 | 占位页面 | 仅展示静态提示的极简页面只保留 `XxxPage.tsx` | 无 `hook/` 与 `layout/` 目录 |
| S-04 | 必须 | 非 CRUD 特殊页面 | 可不适用 `DataTable`，但仍须遵循文件夹结构、Hook 提取与公共 `Dialog` | 结构与数据层符合 H-01、H-05 |
| S-05 | 可以 | 独立子域 | 与主流程无共享状态的子域查询或表单逻辑拆为独立 Hook，如 `useXxxSubData.ts`、`useAutoSave.ts` | 子域 Hook 不被组合器强制耦合 |

---

## 5. 示例

以下示例以 `Xxx` 为模块名，使用本仓库公共能力与路径别名，可直接作为新增页面起点。

### 5.1 `useXxxQuery.ts`

```ts
/**
 * 模块列表查询 Hook：封装分页、搜索与列表读取。
 * 复用约定：分页状态由 usePagination 管理，业务数据经 @apps/services 获取。
 * 关键约束：搜索条件变更时重置页码，列表空值兜底为空数组。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { usePagination } from '@apps/hooks/usePagination'
import { xxxService } from '@apps/services'
import type { XxxItem } from '../Xxx.types'

export interface UseXxxQueryResult {
    list: XxxItem[]
    isLoading: boolean
    page: number
    setPage: (page: number) => void
    totalPages: number
    searchText: string
    setSearchText: (text: string) => void
}

export const useXxxQuery = (): UseXxxQueryResult => {
    const { page, setPage, getTotalPages, reset } = usePagination()
    const [searchText, setSearchText] = useState('')

    const { data: res, isLoading } = useQuery({
        queryKey: ['xxx', 'list', page, searchText],
        queryFn: () => xxxService.list({ page, pageSize: 20, name: searchText || undefined }),
    })

    const handleSetSearch = (text: string): void => {
        setSearchText(text)
        reset()
    }

    return {
        list: res?.list ?? [],
        isLoading,
        page,
        setPage,
        totalPages: getTotalPages(res?.total ?? 0),
        searchText,
        setSearchText: handleSetSearch,
    }
}
```

### 5.2 `useXxxMutations.ts`

```ts
/**
 * 模块写操作 Hook：封装增删改、表单弹窗与操作回调。
 * 复用约定：弹窗状态由 useFormDialog 管理，成功后按资源键失效列表缓存。
 * 关键约束：提交前校验必填项，失败信息须向用户展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import { useFormDialog } from '@apps/hooks/useFormDialog'
import { xxxService } from '@apps/services'
import type { XxxFormData, XxxItem } from '../Xxx.types'

export interface UseXxxMutationsResult {
    isOpen: boolean
    editingItem: XxxItem | null
    formData: XxxFormData
    setFormData: Dispatch<SetStateAction<XxxFormData>>
    deleteTarget: XxxItem | null
    setDeleteTarget: (item: XxxItem | null) => void
    openCreate: () => void
    openEdit: (item: XxxItem) => void
    close: () => void
    handleSubmit: () => void
    handleDelete: () => void
    isPending: boolean
    isDeleting: boolean
}

const INITIAL_FORM: XxxFormData = { name: '' }
const mapXxxToForm = (item: XxxItem): XxxFormData => ({ name: item.name })
const getErrorText = (err: unknown): string =>
    err instanceof Error ? err.message : '操作失败'

export const useXxxMutations = (): UseXxxMutationsResult => {
    const queryClient = useQueryClient()
    const { isOpen, editingItem, formData, setFormData, openCreate, openEdit, close } =
        useFormDialog<XxxItem, XxxFormData>(INITIAL_FORM, mapXxxToForm)
    const [deleteTarget, setDeleteTarget] = useState<XxxItem | null>(null)

    const invalidateXxx = (): Promise<void> =>
        queryClient.invalidateQueries({ queryKey: ['xxx'] })

    const createMutation = useMutation({
        mutationFn: (data: XxxFormData) => xxxService.create(data),
        onSuccess: async () => {
            await invalidateXxx()
            close()
            toastSuccess('创建成功')
        },
        onError: (err: unknown) => toastFailure(getErrorText(err)),
    })

    const updateMutation = useMutation({
        mutationFn: ({ id, data }: { id: number; data: XxxFormData }) =>
            xxxService.update(id, data),
        onSuccess: async () => {
            await invalidateXxx()
            close()
            toastSuccess('更新成功')
        },
        onError: (err: unknown) => toastFailure(getErrorText(err)),
    })

    const deleteMutation = useMutation({
        mutationFn: (id: number) => xxxService.remove(id),
        onSuccess: async () => {
            await invalidateXxx()
            setDeleteTarget(null)
            toastSuccess('已删除')
        },
        onError: (err: unknown) => toastFailure(getErrorText(err)),
    })

    const handleSubmit = (): void => {
        if (!formData.name.trim()) {
            toastFailure('名称不能为空')
            return
        }
        if (editingItem) {
            updateMutation.mutate({ id: editingItem.id, data: formData })
        } else {
            createMutation.mutate(formData)
        }
    }

    const handleDelete = (): void => {
        if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
    }

    return {
        isOpen,
        editingItem,
        formData,
        setFormData,
        deleteTarget,
        setDeleteTarget,
        openCreate,
        openEdit,
        close,
        handleSubmit,
        handleDelete,
        isPending: createMutation.isPending || updateMutation.isPending,
        isDeleting: deleteMutation.isPending,
    }
}
```

### 5.3 `useXxx.ts`

```ts
/**
 * 模块页面组合器：合并查询与写操作接口，作为页面唯一数据入口。
 * 复用约定：仅调用 useXxxQuery 与 useXxxMutations，不新增业务逻辑。
 * 关键约束：返回类型由子 Hook 结果类型组合而成，避免重复维护字段。
 */
'use client'

import { useXxxMutations } from './useXxxMutations'
import { useXxxQuery } from './useXxxQuery'
import type { UseXxxMutationsResult } from './useXxxMutations'
import type { UseXxxQueryResult } from './useXxxQuery'

export type UseXxxResult = UseXxxQueryResult & UseXxxMutationsResult

export const useXxx = (): UseXxxResult => {
    const query = useXxxQuery()
    const mutations = useXxxMutations()

    return { ...query, ...mutations }
}
```

### 5.4 页面入口组装片段

```tsx
/**
 * 模块页面组装层：连接 useXxx 与展示组件。
 * 复用约定：数据与操作回调由组合器统一提供，页面私有子组件置于 layout/、页面内复用块置于 block/，公共业务块复用 @apps/blocks/* 或 @packages/blocks/*。
 * 关键约束：组件命名为 XxxPage 并默认导出以适配 lazy()；业务类型定义在 Xxx.types.ts，入口仅做解构与透传。
 */
'use client'

import { useXxx } from './hook/useXxx'
import type { ReactElement } from 'react'

export default function XxxPage(): ReactElement {
    const { list, isLoading, page, setPage, totalPages, searchText, setSearchText, openCreate } = useXxx()

    return <div>{/* 将解构结果透传给 layout/、block/ 子组件与公共业务块 */}</div>
}
```

---

## 6. 验收核对清单

新增页面提交前逐项核对，任一条「必须 / 禁止」未通过不得合并：

| 序号 | 核对项 | 对应规则 |
| --- | --- | --- |
| 1 | 页面模块包含 `XxxPage.tsx`、`Xxx.types.ts`、`hook/` 与 `layout/`，按需含 `block/`；公共能力位于 `apps/src/hooks/`；按拆分条件选用三件套或单文件 | H-01、H-02、S-01 ~ S-05 |
| 2 | 每个模块文件首行 3–8 行中文 JSDoc，紧随 `'use client'`，除页面入口外均命名导出 | H-03、H-04 |
| 3 | Query Hook 无写操作，分页与搜索重置正确，空值兜底与总页数正确 | Q-01、Q-02、Q-04、Q-05 |
| 4 | `queryKey` 为 `[resource, ...params, 'list' \| 'detail']`，写操作按资源前缀失效 | Q-03、M-02 |
| 5 | 每个写操作有 `onSuccess` 缓存失效与状态归位、`onError` 错误提示 | M-01 ~ M-03 |
| 6 | 弹窗复用 `useFormDialog`，`handleSubmit` 先校验再分流，等待态已汇总 | M-04 ~ M-07 |
| 7 | 组合器仅合并子 Hook，返回类型用 `&` 或 `extends`；入口默认导出 `XxxPage`，不写请求与业务类型 | C-01 ~ C-04 |
| 8 | `layout / layouts`、页面私有 `block/` 与公共 `block / blocks` 边界清晰，子组件与业务块均由 props 注入数据与回调、无直接请求 | L-01 ~ L-05 |
| 9 | 页面级错误合并为单一 `pageMessage`，在 `AppHeader` 后以 `AppMessage` 展示，无内联裸 `text-destructive` 错误段落 | L-06 |
| 10 | 无 `any`、双重断言、`eslint-disable` 与纯转发 re-export；导入顺序与格式合规 | T-01 ~ T-06 |
| 11 | `pnpm run lint`、`pnpm run typecheck`、`pnpm run test` 通过 | T-03、T-04 |
