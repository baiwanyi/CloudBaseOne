# CloudbaseOne 规划—代码完整缺口审计

| 元数据 | 值 |
| --- | --- |
| 状态 | 审计稿（只审计不改代码） |
| 日期 | 2026-12-25 |
| 审计对象 | `cloudbaseone/` 当前代码：10 个源码云函数 + 5 个扩展模块 + 框架底座 |
| 规划基准 | `docs/plan/`：v1.44 主方案，38 个功能模块、15 个业务云函数 + `jobs`、315 条端点契约、四周期开发计划 |
| 对照审查稿 | `docs/gap-review-webian-merchant.md`（v0.1，2026-12-25，以 `../webian-merchant-cloudbase/docs/` 为基准） |
| 事实来源 | 现状以 `cloudbaseone` 代码为准；规划口径以 `docs/plan/` 正文为准；审查稿作为对照与待校验结论 |
| 判定标准 | 「部分实现」= 已有同域能力、表或端点但未覆盖规划职责或口径不一致；「完全缺失」= 无端点、无表、无页面、无非目标说明；「归属外」= 规划明确由消费端承担，不计入框架缺口 |
| 阅读约定 | 规划路径相对 `docs/plan/`；代码路径相对 `cloudbaseone/` |

---

## 0. 审计结论

1. **首要发现是职责定位冲突，而非功能缺口**。`docs/plan/02-架构与设计/项目文件组织规划.md` §1.2/§3.3/§4.2 与 `云函数规划.md` §7 明确约定：`cloudbaseone` 是框架源，只维护 `health`、`cloudbase`（及可选 `wechat`）框架函数与底座能力；**15+1 个业务云函数、38 个模块及端应用归消费端 `cloudfunctions/`**，消费端 `cbf build` 时合并生成到 `.cloudbase/`，同名中止。`docs/gap-review-webian-merchant.md` 把消费端规划整体作为 `cloudbaseone` 的改造清单，与规划正文相反。开工前必须先拍板采用「框架/消费端分离」还是「cloudbaseone 单体承载业务」。
2. **按代码事实，38 个规划模块部分实现 13 个、完全缺失 25 个（P0 10、P1 15）、完整落地 0 个**，与审查稿统计一致；但其中仅少数属于框架底座职责，其余在分离口径下是消费端待建模块。
3. **按框架职责，cloudbaseone 的真实缺口集中在底座能力**：多租户 `tenant_id bigint` + RLS `app.current_tenant` 契约与幂等权威、CloudBase Auth 身份接入（规划明确不自建 Token）、6 角色与 `{module}:{action}` 矩阵、整数分统一（当前支付已用 `BIGINT` 分，商品/订单仍 `NUMERIC(10,2)`，双口径并存）、DTO 白名单与 `success/data/error` vs V4 四字段包络统一、熔断/配额/费用预警、日志采集与安全响应头、`jobs` 定时调度方案。
4. **现状精确基线**：10 个源码云函数（`health` 为框架自带、源码不在本仓库）+ 5 个扩展模块 + 156 条 HTTP 端点 + 44 张逻辑表 + 26 个权限码 + 13 条内置路由 / 15 组模块页面 + 43 个测试文件 / 449 项用例 + 85 个 SQL 文件（26 个基础迁移、9 个 schema、3 个 seed、47 个模块 SQL）。`.cloudbase/manifest.json` 声明 11 个函数（含 `health`）。
5. **审查稿存在 8 处需要修正或补充的事实与口径问题**（详见 §2、§5.4、§8），包括基础迁移数、金额双口径、RLS 覆盖细节、6 项已定稿归属仍列「待决策」、4.27 权威表已定、`v1.44 / Web 端方案 v1.6` 三端拆分未覆盖、规划内部冲突未揭示。
6. **规划文档自身存在 8 处口径冲突**（详见 §8），其中响应包络、函数归属、三端目录结构、订单渠道枚举、订阅配额 vs 积分计费五项会直接决定代码形态，必须与阶段 0 决策一并冻结。

---

## 1. 审计范围、基准与方法

| 项 | 说明 |
| --- | --- |
| 规划基准 | `README.md`（v1.44）、`03-功能模块设计/00-模块设计索引.md`（38 模块）、`02-架构与设计/云函数规划.md`（16 函数 / 315 端点）、`02-架构与设计/总体架构.md`、`项目文件组织规划.md`、`代码复用评估.md`、`06-工程规范与计划/开发规范.md`、`开发计划.md`、`术语约定.md`、`05-支付安全与运维/安全开发规范.md` |
| 现状取证 | `cloudfunctions/*`、`modules/*/{module.ts,*.contracts.ts,README.md,database/*}`、`packages/{contracts,database,fn,http,register}`、`apps/src/register/router.ts`、`apps/src/pages/`、`cloudbaseone.config.ts`、`.cloudbase/manifest.json`、`__tests__/`、`README.md`、`docs/guide-security.md` |
| 事实优先级 | 代码 > 规划正文 > 审查稿；规划内部冲突时标注冲突并列入阶段 0 决策，不自行裁决 |
| 覆盖维度 | 职责边界、结构性口径、38 模块、16 云函数/315 端点、数据模型、页面、权限、安全与非功能、规划内部一致性、分期与阻塞 |

---

## 2. 基线核对：代码事实 vs 审查稿

| 核对项 | 审查稿表述 | 代码实测 | 结论 |
| --- | --- | --- | --- |
| 云函数 | 10 个源码 + `health` | `cloudfunctions/` 10 个目录；`.cloudbase/manifest.json` 11 个函数（含 `health`，`health` 源码不在本仓库） | 一致；补充 `health` 为框架函数 |
| HTTP 端点 | 约 156 条 | 156 条（auth 19、content 50、product 42、payment 14、options 9、system 8、order 5、scene 5、agent 4、auditor 0） | 一致 |
| 基础迁移 | 28 个基础迁移 | `packages/database/migrations/` 26 个；另有 schema 9、seeds 3、模块 SQL 47，合计 85 | **需修正**：实际 26 个基础迁移 |
| 测试 | 43 文件 / 449 项 | 43 文件 / 约 449 用例（`__tests__/*.test.ts`） | 一致 |
| 金额口径 | `NUMERIC(10,2)` 两位小数 | 商品/订单/价格为 `NUMERIC(10,2)`；支付/退款为 `BIGINT` 整数分（`amount_cents` 等） | **需修正**：当前为双口径并存，而非全量两位小数 |
| RLS | `ENABLE + FORCE RLS`，`app.tenant_id` | 41 张表有 `tenant_isolation` 策略（`app.tenant_id`）；`cbos.{permissions,roles,users}` 未见 RLS 语句 | **需补充**：3 张认证表无 RLS |
| 租户 ID | `tenant_id TEXT` | 全部业务表 `tenant_id TEXT NOT NULL`（`tenant_payment_config` 为主键） | 一致 |
| 权限码 | 16 通用 + 5 模块 `read/update` | 16 通用（`permission.ts:8-25`）+ 10 模块 = 26 个 | 一致 |
| 路由与页面 | 13 内置 + 15 模块页面 | `apps/src/register/router.ts:20-98` 13 条内置；5 模块 15 组 `*Page.tsx` + 15 个 `*.page.ts`；顶层另有登录/注册/403/404 | 一致 |
| 响应包络 | V4 四字段 `{requestId, code, message, result}` | `packages/http/api-response.ts:22-33` 按 `result` 键判定；`packages/contracts/api-response.ts` 重导出 `cloudfunctionone` 包络类型 | 一致 |
| 文档自述 | `README.md` 仍写「5 个云函数」 | `README.md:8,36,84` 写 5 个；`:86` 写 28 个测试；`:161` 称 `modules/` 为空；`:152` 写 6 个权限码；`docs/guide-security.md:8` 仍写 5 个云函数 | 一致且缺口更严重：多处自述与代码不符 |

---

## 3. 首要缺口：职责边界与定位冲突

### 3.1 规划正文证据

| 规划位置 | 原文要点 |
| --- | --- |
| `项目文件组织规划.md:3` | 「业务自有云函数在本仓库 `cloudfunctions/` 实现；当前使用的框架函数为 `health`、`cloudbase`，由同级 `../cloudbaseone/` 框架仓库维护，消费端 `cbf build` 时在 `.cloudbase/` 自动生成产物」 |
| `项目文件组织规划.md:12-13` | 「业务自有函数唯一代码源…框架函数 `health`、`cloudbase` 的代码只在同级 `../cloudbaseone/` 框架仓库维护，不在本仓库复制或改写」；「`cbf build` 将框架函数与本仓库 `cloudfunctions/` 合并…同名中止」 |
| `项目文件组织规划.md:134-145` | 框架函数策略表仅 `health`（required）、`cloudbase`（optional）；`wechat` 不启用；业务自有函数按端点需求在消费端 `cloudfunctions/` 新建 |
| `云函数规划.md:147-167` | 业务 `auth` 必须归消费端 `cloudfunctions/auth`，不与框架 `cloudbase` 合并；「若把业务角色逻辑写进框架函数，框架升级会冲掉业务改动」 |
| `开发规范.md:204` | 「业务云函数统一在本仓库 `cloudfunctions/` 实现…框架函数 `health`、`cloudbase` 由同级 `../cloudbaseone/` 维护」 |
| `代码复用评估.md:16,100,110` | 「`E:\Projects\cloudbaseone` 是唯一框架源，`E:\Projects\zhaipress-for-vscode` 是其消费端范例」；「业务云函数统一放本仓库 `cloudfunctions/`，框架函数由 `cloudbaseone` 维护」 |

### 3.2 冲突与现实影响

- 审查稿 §0.3、§3.2、§5 把 15+1 个业务函数整体列为 `cloudbaseone` 的「未建立」缺口，并建议 `cloudbaseone` 承担云函数/后台/契约，与上述规划正文相反。
- 现实代码却已出现**反向越界**：`cloudbaseone` 自带 `auth`、`content`、`product`、`order`、`payment`、`scene`、`agent` 等业务函数，与规划消费端业务函数**同名**。按 `cbf build`「同名中止」规则，消费端无法部署自己的同名业务函数；若直接复用框架内这些函数，又会把业务租户/金额/角色口径绑死在框架仓库，违背「框架升级不冲掉业务改动」。
- `cloudbaseone.config.ts:9` 的 `enabledModules: []` 表示加载全部 5 个扩展模块，进一步固化了业务模块与框架的耦合。

### 3.3 两种口径下的缺口归属（阶段 0 必须二选一）

| 口径 | 定位 | `cloudbaseone` 需补齐 | 消费端需补齐 | 代价 |
| --- | --- | --- | --- | --- |
| **A. 框架/消费端分离（符合 `docs/plan` 正文，推荐）** | `cloudbaseone` 仅提供框架底座与 `health`/`cloudbase`/`wechat`；剥离或迁出 10 个业务函数与 5 个业务模块 | 底座能力（§4）、V4 包络与 `cbf types` 契约、PG 事务/RLS 上下文辅助、幂等与限流、日志采集、`jobs` 调度范式、SDK v3/v4 对齐、文档同步 | 16 个业务函数、38 模块、315 端点、端应用、全部业务表与页面 | 现有 5 模块与 156 端点需迁移/下线；涉及既有消费端（如 `zhaipress-for-vscode`）的兼容确认 |
| **B. cloudbaseone 单体承载业务（符合审查稿假设）** | `cloudbaseone` 升级为多租户业务平台，反向修订 `docs/plan` 的归属约定 | 审查稿 §5 阶段 1–4 全部内容 + 38 模块 + 315 端点 + 前端页面 | 仅端应用（小程序/外向屏/官网）与外设直连 | 破坏性改造：28→26 迁移全量重写、156 端点重排、43 测试文件回归、多租户与整数分全量切换；框架与业务无法独立升级 |

> 审计建议：选 A，并以「框架侧缺口清单（§4 + §9）」作为 `cloudbaseone` 的改造范围；38 模块缺口清单（§5–§7）作为消费端立项输入。若选 B，须先确认其他消费端不受破坏性变更影响。

---

## 4. 结构性口径缺口（框架与业务共同底座）

| 维度 | `cloudbaseone` 现状（代码证据） | `docs/plan` 要求 | 缺口与影响面 | 审查稿核对 |
| --- | --- | --- | --- | --- |
| 租户模型 | 固定单租户 `FIXED_TENANT_ID`；`modules/product/middleware/guards.ts` 的 `createTenantGuard` 回填固定租户；表 `tenant_id TEXT` | `tenant_id bigint`；`tenant_user`/`store_user` 推导 `tenant_id`；共享环境 RLS + 配额、独立环境物理隔离（`总体架构.md` §3） | 全部业务表、RPC、守卫、页面、测试；禁止前端传 `tenant_id` | 一致 |
| RLS | 41 表 `ENABLE + FORCE RLS`，策略 `tenant_id = current_setting('app.tenant_id', true)`；3 张认证表未见 RLS；公开读经 `SECURITY DEFINER` RPC | 策略 `current_setting('app.current_tenant')::bigint`；事务开始 `SET LOCAL`；应用账号非 owner、无 `BYPASSRLS` | 全部迁移与 RPC；需补认证表 RLS 与跨租户越权用例 | 需补充 3 表无 RLS 与公开 RPC 依赖 |
| 身份体系 | 自建 `users/roles/permissions` + 本地账密 + CloudBase 令牌换票 + HttpOnly Cookie/CSRF + 刷新轮换（`cloudfunctions/auth/`） | CloudBase Auth 为唯一身份源，`session.user.id → tenant_user → tenant_id`；不自建 Token/黑名单；`auth` 与框架 `cloudbase` 不合并 | `cloudfunctions/auth`、前端会话链路、权限表；项目记忆另载「当前 CloudBase 环境不支持 V4 beta 默认 GoTrue 认证」，需先验证环境 | 一致；补充环境限制 |
| 角色与权限码 | 14 个通用码 + 5 模块 `read/update` = 26 个；支持自定义角色 CRUD | 6 角色唯一字典 `platform_admin/tenant_owner/store_manager/cashier/finance/support`；`{module}:{action}` 权限矩阵；无自定义角色 create/delete | 角色表、守卫、菜单过滤、全部端点；`finance` 不含 `agent:manage` | 一致 |
| 金额单位 | 商品/订单 `NUMERIC(10,2)`；支付/退款 `BIGINT` 整数分 | 一律整数分 `_cents`，前端不传金额、服务端重算 | 商品、订单、支付、退款、对账契约与页面；统一为分后支付域无需改 | **需修正**：并非全量两位小数 |
| 端点命名 | REST 路径（如 `POST /product/products/upsert`、`GET /system/logs`） | 7 前缀 `public.*/admin.*/business.*/pay.*/auth.*/internal.*/callback.*`（`开发规范.md` §11） | 156 端点重排、契约生成、前端 API 封装 | 一致 |
| 响应包络 | V4 四字段 `{requestId, code, message, result}`（`packages/http/api-response.ts:22-33`） | `云函数规划.md` §4、`开发规范.md` §11 写 `success/data/error`；`CMS核心框架建设方案.md` 写 `ApiResult` + `requestId` | 文档与代码冲突；按项目约定「文档与代码冲突以代码实际实现为准」，应修订规划文档而非改代码 | 一致，但未指出规划内部 `ApiResult` 第三口径 |
| 幂等与缓存 | 支付回调三层幂等、配置 version CAS；限流/封禁依赖文档库集合 | PG 唯一索引为幂等权威；云数据库仅短 Key 缓存、不参与正确性判定 | 支付/退款/回调/打印/计费/离线草稿的幂等落库；缓存失效机制 | 需补充幂等权威差异 |
| 数据访问 | `SECURITY DEFINER` RPC + `cloudsdkone` `RdbService.rpc()`；无 ORM | `app.rdb()` 参数化查询禁止 SQL 拼接；禁用 ORM 与自建身份 | 与 V4 SDK 升级后的 RPC/事务上下文适配 | 需补充 |
| 定时调度 | `auditor` 事件函数 + `/payment/internal/timeout-close` 管理端点 | `jobs` timer 函数；CBF 环境需 `pg_cron + tencentdb_scf` 或云托管 | 超时关单、每日快照、日志清理、通知分发、日聚合、积分过期、自动对账 | 一致 |

---

## 5. 38 模块覆盖度逐项审计

统计口径与审查稿一致：**部分实现 13 个（全为 P0）**、**完全缺失 25 个（P0 10、P1 15）**、**完整落地 0 个**。P0 共 23 个、P1 共 15 个（注：编号 `4.26` 重号，对应「商品属性管理」与「小程序管理」两个模块，合计 38 个）。

### 5.1 部分实现模块（13 个，P0）

| 模块 | 代码现状证据 | 规划要点 | 缺口与改造落点 | 归属判定 |
| --- | --- | --- | --- | --- |
| 4.1 商品管理 | `cloudfunctions/product/routes/products.ts`、`modules/product/` 12 张表、3 页 | 整数分、`mall_visible`、`file_relation`、公开详情字段白名单、`admin.spu.*/admin.sku.*` | 金额分统一、文件引用同步、公开契约对齐 | 分离口径归消费端 |
| 4.2 商品分类 | `cloudfunctions/product/routes/catalog.ts`、`product_categories` | 两级业务分类树、排序图标、属性绑定、`public.category.tree` | 租户化后两级校验与跨租户隔离、公开端点对齐 | 同上 |
| 4.3 库存管理 | `cloudfunctions/product/routes/stock.ts`（6 端点）、`product_stock_logs` | 独立 `inventory` 函数、`sku+store`、入库单、盘点、预警、配方 BOM、移动加权成本 | 拆函数 + 5 张新表 + 门店维度与成本逻辑 | 同上（`inventory`） |
| 4.4 文件上传 | `cloudfunctions/content/routes/media.ts:115-287`、`uploads/uploadmeta/upload_relations` | `service` 函数、`file/file_relation` 表与引用追踪、删除拦截、积分配额 | 表/契约对齐与端点前缀重构（`admin.file.*/business.file.uploadToken`） | 同上（`service`） |
| 4.5 场景值分销 | `modules/scene/` 仅 `scene_products`、5 端点 | `marketing` 函数、6 位全局短码、`scene.resolve`、一次性 `scene_token`、访问日志/日销统计 | 新增 `scene`/`scene_visit_log`/`scene_daily_stats`/`mini_program_codes` | 同上（`marketing`，**规划已定稿**） |
| 4.6 代理商提成 | `modules/agent/` 仅 `agent_product_scopes`、4 端点；`agent_sales_records` 在 order 域 | `marketing` 函数、代理商档案、计佣冲正、二级下线、返佣周期、提现审核 | 新增 `agent/agent_level/agent_team_relation/commission_rule` 与结算端点 | 同上（`marketing`） |
| 4.7 订单管理 | `modules/order/order.contracts.ts:23-35` 七态、5 端点、`orders/order_items/agent_sales_records` | 支付子状态分层、发货、退款申请审批、`5→2/5→3/5→4` 拒绝回退、归因固化、渠道枚举 | 表名 `order_item` 对齐、发货/归因/审批端点、渠道枚举冲突待裁决 | 同上（`order`） |
| 4.8 支付 | `modules/payment/README.md:31-68`、14 端点、微信 APIv3 四头验签三层幂等 | 支付宝通道、日终自动对账、进件直连、多次部分退款累计≤实付、整数分 | 金额已用分；补支付宝、自动对账、进件；4 条资质阻塞 | 同上（`payment`） |
| 4.14 登录与认证 | `cloudfunctions/auth/` 19 端点、自建 `users/roles/permissions` + Cookie 会话 | CloudBase Auth 唯一身份源、`tenant_user/store_user/login_log/display_device`、`auth.checkSetup/setup/currentUser` | 身份模型切换、6 角色矩阵、PG 化日志；openid 隐私措辞阻塞 | 框架底座 + 消费端 `auth` |
| 4.15 系统运维 | `cloudfunctions/system/routes.ts:28-87`（8 端点）、`auditor/index.ts`、文档库 `cb_*` 日志 | `config` 函数、`data_snapshot/operation_log/log_export_audit` PG 化、快照创建/恢复、操作日志 Diff 脱敏、导出审计 | 三类日志 PG 化、快照与导出审计、定时清理归 `jobs` | 框架底座 + 消费端 `config` |
| 4.16 系统配置 | `cloudfunctions/options/` 9 端点、AES-256-GCM、version CAS、云数据库集合 | `config` 函数、PG `system_config/config_history` + RLS、历史/回滚/导入导出/连接测试、16 组分组白名单 | 存储介质切换、密钥分域托管、公开白名单缓存失效 | 框架底座 + 消费端 `config` |
| 4.26 商品属性管理 | `modules/product/` 品牌、属性组/定义/预设值、分类绑定、SPU 赋值、2 页 | 多租户/整数分口径复核、`public.attribute.filterOptions`、属性删除守卫 | 主体基本齐全；补公开筛选选项与搜索联动 | 分离口径归消费端 |
| 4.27 售后模板 | `modules/product/module.ts:10-20` 复用 `ContentPage`、存 `cbos.posts(post_type='aftersale_template')` | 权威表 **`aftersale_template`**（`4.27` §5:76-90）+ `spu.aftersale_template_id` + `file_relation` | 存储模型从 `posts` 迁至独立表；补公开读取、状态机、图片引用同步 | 同上（`product`）；**规划已定稿，审查稿仍列待决策** |

### 5.2 完全缺失的 P0 模块（10 个）

| 模块 | 规划归属函数 | 核心缺口 | 依赖 / 阻塞 |
| --- | --- | --- | --- |
| 4.9 收款接龙 | `order`（**规划已定稿**） | `collection/collection_item/collection_record`；支付成功生成 `orders(channel=COLLECTION)`；`admin/business.collection.*`、`pay.collectionCallback`、CSV 导出 | 4.5/4.7/4.8；手机号导出授权 |
| 4.10 物流 | `logistics` | Provider、面单、轨迹、回调验签 + 5 分钟防重放；`delivery/logistics_account/print_record` | 4.7/4.12 |
| 4.11 仪表盘 | `dashboard` | 待办/成交/趋势/排行、三层数据策略；`daily_stats/mini_program_stats/inventory_health_snapshot`；替换后台占位页 | 4.7/4.8/4.6/4.3；共享 AppID 数据分析维度 |
| 4.12 小程序通知 | `service` | 订阅消息模板、触发场景、幂等与发送记录；`notification_record/notify_template_config` | 4.7/4.8/4.10/4.9 |
| 4.13 智能客服 | `service` | 题库→CloudBase AI→人工三级路由；`cs_session/cs_session_context/cs_message/ai_call_record/wx_cs_account` | 4.5/4.7/4.16/4.25；AI 配额 |
| 4.17 数据预拉取 | `dashboard` | 单请求聚合、模块白名单、`prefetch:*` 缓存与失效、场景差异化 | 4.2/4.1/4.5/4.12/4.16/4.26 小程序管理 |
| 4.26 小程序管理 | `content`（**规划已定稿**） | `mini_program_item`、首页模块注册表、公告、预加载 | 4.4/4.17/4.16 |
| 4.28 租户积分计费 | `credit` | B 端积分账户、预留/提交/回滚、阶梯费用、加量包；8 张 `credit_*` 表 | 4.14/4.16/4.7/4.8/4.13/4.10/4.17；2 条阻塞 |
| 4.30 积分明细 | `credit` | 只读 `admin.credit.balance/campaignList/ledger/trend/export/ledgerPlatform`；前端不计算余额 | 4.28/4.29/4.14 |
| 4.33 打印 | `terminal` | 小票 TCP 9100 / 杯贴 BLE 任务生成；`print_task/print_record/print_template/printer_config`；补打审计 | 4.7/4.8/4.16/4.4；端侧外设归消费端 |

### 5.3 完全缺失的 P1 模块（15 个）

| 模块 | 规划归属函数 | 核心缺口 | 依赖 / 阻塞 |
| --- | --- | --- | --- |
| 4.18 会员体系 | `member` | 三账本（成长值/积分/储值）、等级、签到、隐私注销；`customer/identity_link/member_point_log/signin_record/member_benefit_card` | 4.14/4.20/4.21/4.7/4.8；3 条阻塞 |
| 4.19 营销工具 | `member` | 满减/满折/包邮/充值赠送与叠加顺序；`promotion_activity/promotion_hit_log/recharge_gift_config` | 4.20/4.21/4.18/4.7；秒杀拼团砍价不纳入 v1 |
| 4.20 优惠券系统 | `member` | 券模板、发放、领取校验、核销、退款回退、过期统计；`coupon_template/user_coupon/coupon_log` | 4.18/4.21/4.5/4.7；2 条阻塞 |
| 4.21 积分系统 | `member` | 顾客积分获取/过期/抵现/逆向回退；`member_point_balance`；与 4.28–4.30 隔离 | 4.18/4.20/4.19/4.7；积分倍率与有效期 |
| 4.22 商品评价 | `product`（**规划已定稿**） | `product_review/review_image/review_reply/review_stats` 与 9 组端点；现状 `cloudfunctions/content/routes/posts.ts:68-75` 评论接口固定返回空列表 | 4.7/4.25/4.4/4.1 |
| 4.23 搜索与推荐 | `content` | `search_hot_word/search_log/user_favorite/user_browse_history` 与搜索/收藏/历史端点 | 4.1/4.26/4.5/4.17 |
| 4.24 内容运营 | `content` | 运营位/档位广告服务端注入/推送任务与效果；`operation_position/ad_slot/push_task/push_record/position_stats` | 4.26 小程序管理/4.12/4.28 |
| 4.25 内容审核 | `content` | 敏感词库、评价/内容审核、风控规则/告警、导出脱敏；`sensitive_word/content_audit/risk_rule/risk_alert` | 4.22/4.7/4.6/4.9/4.13/4.24/4.15；风控阈值 |
| 4.29 积分活动 | `credit` | `credit_campaign/credit_campaign_claim`、每日登录赠送、幂等防刷与预算保护（本期仅 `DAILY_LOGIN`） | 4.28/4.14/4.30 |
| 4.31 外卖接入 | `takeout` | v1 手工录入、渠道账本、OAuth/推送预留；`channel_refund/channel_auth/channel_reconcile_diff` | 4.7/4.8/4.3/4.10/4.33；美团服务商资质 |
| 4.32 外向屏 | `terminal` | `display_device/display_state/display_material` 与 `admin.display.*/public.display.connect`；CloudRun WS 归消费端 | 4.7/4.8/4.24/4.4；CloudRun 最小实例 |
| 4.34 离线降级收银 | `terminal` | `offline_draft/offline_sync_log`、`client_event_id` 幂等补录、异常三态；本地队列归消费端 | 4.7/4.8/4.3/4.33 |
| 4.35 经营预估与分析 | `dashboard` | `forecast_snapshot/analysis_alert/forecast_deviation_reason` 与预测/对比/异常端点 | 4.1/4.3/4.7/4.11/4.16 |
| 4.36 小程序码与专属报价 | `marketing` | `mini_program_codes/merchant_profile/merchant_showcase/customer_quote/customer_quote_item`、`CUSTOMER_QUOTE` 场景 | 4.5/4.1/4.7/4.13/4.4 |
| 4.37 分级数据同步 | `terminal` | `sync_event/tenant_sync_config`、强一致/可延迟/只读三级与批量幂等落库 | 4.16/4.1/4.36/4.33 |

### 5.4 审查稿已列「待决策」但规划已定稿的 6 项

| 审查稿位置 | 审查稿写法 | 规划定稿 |
| --- | --- | --- |
| §4.1 4.5 | 「`scene.resolve` 归 `marketing` 或保留 `scene`」 | `云函数规划.md` §1：`marketing` |
| §4.2 4.9 | 「归 `order` 或 `marketing` 需决策」 | `云函数规划.md` §1：`order` |
| §4.3 4.22 | 「需明确归 `product` 还是 `content`」 | `云函数规划.md` §1：`product` |
| §3.2/§4.1 4.4 | 「新建或演进」 | `云函数规划.md` §1：`service` |
| §4.2 4.26 小程序管理 | 「在 `content` 或独立模块」 | `云函数规划.md` §1：`content` |
| §6 4.27 售后模板 | 「复用 `posts` 还是改为 `aftersale_template` 表」 | `4.27-售后模板模块详细设计.md` §5:76-90：权威表 `aftersale_template` |

---

## 6. 云函数与端点缺口

| 规划函数 | 承载模块 | `cloudbaseone` 现状 | 差距 | 归属判定 |
| --- | --- | --- | --- | --- |
| `auth` | 4.14 | 有 19 端点，自建会话/RBAC | 切换 CloudBase Auth + 多租户 + 6 角色 + `login_log` PG 化；**与规划消费端 `auth` 同名冲突** | 框架底座改造 + 消费端业务 `auth` |
| `product` | 4.1/4.2/4.22/4.26 属性/4.27 | 有 42 端点 | 整数分、`mall_visible`、`file_relation`、补评价 4.22、售后模板表对齐；**同名冲突** | 分离口径归消费端 |
| `inventory` | 4.3 | 内嵌在 `product`（6 端点，SKU 粒度） | 拆出独立函数 + `sku+store`、入库单、盘点、预警、BOM | 消费端 |
| `order` | 4.7、4.9 | 有 5 端点 | 补发货/归因/审批、退款拒绝回退、接龙；**同名冲突** | 消费端 |
| `payment` | 4.8 | 有 14 端点，微信链路 | 支付宝、自动对账、进件直连；**同名冲突** | 消费端 |
| `logistics` | 4.10 | 无 | 新建 16 组端点与回调验签 | 消费端 |
| `member` | 4.18–4.21 | 无 | 新建会员/营销/券/积分 | 消费端 |
| `marketing` | 4.5、4.6、4.36 | `scene` 5 + `agent` 4 端点雏形 | 合并场景、代理、小程序码与专属报价；补主体/返佣/提现 | 消费端 |
| `content` | 4.23–4.25、4.26 小程序管理 | 有 50 端点（通用 CMS/媒体/静态站点） | 补搜索、热词、运营位、审核、风控、`mini_program_item`；**同名冲突** | 消费端 |
| `service` | 4.4、4.12、4.13 | 4.4 能力在 `content/media.ts` | 归纳文件契约、补订阅消息、智能客服三级路由 | 消费端 |
| `credit` | 4.28–4.30 | 无 | 新建 B 端积分账户/预留回滚/阶梯费用/活动/明细 | 消费端 |
| `dashboard` | 4.11、4.17、4.35 | 仅 `/system/cloudbase/monitor` 等运维端点 | 新建经营仪表盘、预拉取聚合、经营预估 | 消费端 |
| `config` | 4.15、4.16 | `options` 9 + `system` 8 + `auditor` 事件 | 收敛为 `config`，补快照/操作日志 PG 化/导出审计/配置历史回滚 | 框架底座能力 + 消费端 `config` |
| `takeout` | 4.31 | 无 | 新建手工录入、渠道账本、日终对账 | 消费端 |
| `terminal` | 4.32–4.34、4.37 | 无 | 新建打印任务、外向屏状态、离线草稿、分级同步 | 消费端 |
| `jobs` | 跨域定时 | 无（`auditor` 为事件函数，超时关单为管理端点） | 新建 timer + `pg_cron + tencentdb_scf` / 云托管方案 | 框架提供调度范式 + 消费端落地 |

**端点总量差距**：规划 315 条端点契约（`云函数规划.md:11`）vs 现状 156 条 REST 端点；命名体系（7 前缀 vs REST 路径）与包络（规划 `success/data/error` vs 代码 V4 四字段）均不一致。按项目「文档与代码冲突以代码实际实现为准」约定，应修订规划文档包络口径，而非改动框架包络。

---

## 7. 数据模型、页面与权限缺口

### 7.1 数据模型

现状 44 张逻辑表（`cbos.*`），全部 `tenant_id TEXT`，41 张表 RLS 策略用 `app.tenant_id`。规划完全缺失的表按域归纳：

- **底座**：`tenant`、`tenant_user`、`store_user`、`login_log`、`display_device`、`system_config`、`config_history`、`data_snapshot`、`operation_log`、`log_export_audit`；现有 `users/roles/permissions` 与 `OPTION_COLLECTIONS.options`、`cb_*` 日志集合口径不同。
- **商品与库存**：`sku_store_stock`、`stock_log`、`stock_inbound`、`stock_alert`、`recipe`、`file`、`file_relation`、`aftersale_template`；现有 `products/product_skus/product_stock_logs/product_price_logs` 为单仓 SKU 库存与两位小数金额。
- **场景/代理/接龙**：`scene`、`scene_visit_log`、`scene_daily_stats`、`mini_program_codes`、`agent`、`commission_rule`、`agent_level`、`agent_team_relation`、`collection*`；现有仅 `scene_products`、`agent_product_scopes`、`agent_sales_records`。
- **交易与履约**：`delivery`、`logistics_account`、`print_record`、`order_item`（单数，现状 `order_items`）、`after_sale_order`；`refund` 在 payment 域且无独立售后申请单。
- **会员与营销**：`customer`、`identity_link`、`member_point_log`、`signin_record`、`member_benefit_card`、`promotion_activity*`、`coupon_*`、`member_point_balance`。
- **内容与审核**：`product_review*`、`search_hot_word`、`search_log`、`user_favorite`、`user_browse_history`、`operation_position`、`ad_slot`、`push_task`、`push_record`、`sensitive_word`、`content_audit`、`risk_rule`、`risk_alert`、`mini_program_item`。
- **计费与端侧**：`credit_*`（8 张）+ `credit_campaign*`、`channel_*`、`display_*`、`print_*`、`offline_*`、`forecast_snapshot`、`analysis_alert`、`merchant_profile`、`customer_quote*`、`sync_event`、`tenant_sync_config`。
- **商城与订阅（38 模块之外）**：`customer_address`、`mall_freight_template`、`mall_cart`、`quota_counter`、`pricing_plan`、`subscription`、`invoice`、`site_content`、`pricing_plan`（官网定价）。

### 7.2 后台页面

- 现有：13 条内置路由（仪表盘占位、内容/媒体/options/日志/用户/角色）+ 5 模块 15 组页面（商品域 9–10、订单 1、支付/退款/对账 3、场景商品 1、代理商范围 1）。
- 缺失：库存/入库/预警/配方、商城配置、会员/积分/储值、营销活动、优惠券、顾客积分、评价审核、搜索热词、运营位/广告位/推送、敏感词与风控告警、物流运单与面单、打印模板设计器与打印记录、租户积分计费/活动/明细、外卖手工录入与对账、系统配置历史/快照/操作日志、订阅付费与配额、官网内容管理、登录日志与 6 角色租户授权页。
- 审查稿未覆盖的 v1.44 / Web 端方案 v1.6 新增：`website/` 独立 root（官网+租户单页/文章页 SSG）、构建期 `content-source`、联系表单 `public.contact_submit`（后端待实现）、`display/` 独立 root；与 `项目文件组织规划.md` v1.3「单一 Vite 工程双入口」冲突（详见 §8）。

### 7.3 权限码

现有 26 个：`permission.ts:8-25` 的 16 个通用码（`options:*`、`content:*`、`site:*`、`log:read`、`user:*`、`role:*`、`permission:read`）+ 5 模块各 `read/update`。规划为 6 角色 + `{module}:{action}` 矩阵，缺口示例：

| 规划权限码 | 现状最接近 | 差异 |
| --- | --- | --- |
| `system:user` | `user:manage/read/update/delete` | 命名与粒度不一致；缺租户范围限定 |
| `system:role` | `role:read/create/update/delete` | 规划无自定义角色 create/delete（6 角色固定字典） |
| `system:log` | `log:read` | 缺登录日志/告警区分 |
| `config:manage` | `options:read/update` | 命名不一致；缺历史/回滚/导入导出 |
| `snapshot:manage` | 无 | 4.15 快照管理完全缺失 |
| `log:view` | `log:read` | 需统一为一张矩阵 |
| `order:ship`、`credit:*`、`print:*`、`sync:*` 等 | 无 | 大量模块级动作未定义 |

---

## 8. 规划自身不一致与审查稿未覆盖项

| # | 冲突 / 遗漏 | 证据 | 影响 |
| --- | --- | --- | --- |
| 1 | **函数归属相反** | `项目文件组织规划.md:3,12-13,134-145`、`云函数规划.md:147-167` vs `gap-review-webian-merchant.md` §0.3/§3.2/§5 | 决定改造对象，见 §3 |
| 2 | **前端工程形态冲突** | `README.md:44` 与 `Web端方案.md` v1.6：三端独立 Vite root（`website/`/`apps/`/`display/`）、官网不用 shadcn/ui；`项目文件组织规划.md` v1.3 §4.2/§11 与 `开发规范.md` §1/§12：单一 Vite 工程 `index.html`+`display.html` 双入口，`apps/src/display/` | 目录结构、构建脚本、部署产物完全不同 |
| 3 | **版本号不一致** | `README.md:5` 写 1.43，变更记录已到 1.44（:335）；`Web端方案.md` 实为 1.6，README 变更记录称升级 1.5 | 基准口径需冻结 |
| 4 | **响应包络三套口径** | 代码 V4 `{requestId, code, message, result}`；`云函数规划.md` §4、`开发规范.md` §11 写 `success/data/error`；`CMS核心框架建设方案.md:58,856` 写 `ApiResult` + `requestId` | 契约生成与前端封装，须以代码为准统一修订文档 |
| 5 | **端点前缀数量不一** | `00-模块设计索引.md` §1 列 6 个（无 `callback.*`）；`开发规范.md` §11:208 与 `云函数规划.md` §1 列 7 个 | 回调面命名需统一 |
| 6 | **订单渠道枚举冲突** | `4.7-订单管理模块详细设计.md:114` 为 `POS/ORDERING/MALL/TAKEOUT/COLLECTION`；`项目文件组织规划.md:446` 为 `POS/DELIVERY/MALL` | 订单、支付、外卖、接龙、商城的渠道判定 |
| 7 | **订阅配额 vs 积分计费双口径** | `开发计划.md` v1.1 §3.2/§3.3/§8 仍排 `pricing_plan/subscription/quota_counter`；4.28–4.30 已改为 B 端 `credit_*` 积分计费 | 计费数据模型与排期需二选一 |
| 8 | **技术栈版本冲突** | `CMS核心框架建设方案.md:54`（待评审）写 Node>=26、React Router 8.5.3、Vite 8、TS 6；主方案 `README.md` 与 `开发规范.md` 为 React Router v7 | 依赖选型需冻结 |
| 9 | **其他审查稿未覆盖** | `4.26` 编号重号；`开发计划.md` §7.1 分项和 124 人·天 vs 合计 145 人·天；`public.contact_submit` 新增待实现；`4.27` 权威表已定 | 索引命名、排期与接口清单需同步 |

---

## 9. 安全与非功能缺口

### 9.1 `docs/guide-security.md` §10 未实现项事实表（8 类）

1. 2FA/敏感二次认证/JWKS/`__Host-` Cookie/HTTP→HTTPS 跳转；
2. NestJS AuthGuard 与 DTO 变换（对应规划 DTO 白名单、禁止返回数据库实体）；
3. 熔断/配额/费用预警/短信服务端 60 秒限次/媒体上传专属配额；
4. `Permissions-Policy`/响应头 CSP `frame-ancestors`/静态托管自定义响应头/`helmet`；
5. KMS/Vault/SSM 与旧 `JWT_SECRET_KEY` 清理（对应规划密钥分域）；
6. ORM 与 DOMPurify/HTML 净化（对应 4.27 Markdown 渲染安全红线）；
7. winston/pino 与 CLS SDK；CLS 仅采集 info 级 stdout，`console.error` 未被采集（异常摘要需 info 级输出）；
8. 隐私政策/用户协议/同意撤回/可携带性/GDPR-PIPL 专项代码（`retention_policy` 仅为元信息字符串）。

### 9.2 规划安全红线对应缺口

- 幂等权威必须落 PG 唯一索引，云数据库不参与正确性判定；限流器 fail-closed 须区分存储异常与真实超频，禁止把异常伪装成限流（项目记忆载有相关历史故障）；按作用域生成文档主键时须规范化为平台允许字符集。
- 支付/退款金额服务端重算、回调验签与防重放、日志脱敏 Token/密码/手机号/身份证、生产环境不返回堆栈、SSRF 防护（配置连接测试 URL 白名单）。
- 多实例一致缓存（预拉取、限流、封禁）与 `jobs` 定时调度在 CBF 环境的落地方案。

### 9.3 阻塞与开放决策（沿用并补充审查稿 §6）

| 类型 | 事项 | 影响 |
| --- | --- | --- |
| 架构决策 | 框架/消费端分离 vs 单体承载（§3.3） | 全部 |
| 环境限制 | 当前 CloudBase 环境不支持 V4 beta 默认 GoTrue 认证；PG 模式是否已开通、`CloudRun` 是否初始化 | 4.14、4.32、全部 PG 表 |
| 架构决策 | 金额整数分改造范围、不做运行时兼容层 | 4.1/4.3/4.7/4.8/4.28 |
| 架构决策 | `options`→`config`、`system`/`auditor` 归并、库存拆 `inventory` | 4.3/4.15/4.16 |
| 规划冲突 | §8 的 9 项口径冲突逐项冻结 | 全部 |
| 资质阻塞 | 微信支付服务商资质、平台小程序与商户号绑定、子商户进件、支付宝 ISV 授权、美团服务商资质 | 4.8/4.9/4.28/4.31 |
| 产品/财务 | 库存不足支付后处置、积分比例与有效期、充值赠送上限、风控阈值、Token/图片单价 | 4.3/4.7/4.8/4.18–4.21/4.25/4.28 |
| 法务/PIPL | openid 采集与隐私措辞、提现身份证号、接龙手机号导出、储值退款协议、会员注销 | 4.6/4.9/4.14/4.18 |

---

## 10. 分期建议与验收门禁

### 阶段 0：口径冻结（开工前，不可跳过）

1. 在 §3.3 口径 A / B 中拍板；若选 A，冻结 `cloudbaseone` 框架函数白名单（`health`/`cloudbase`/`wechat`）与业务函数迁出计划。
2. 冻结 §4 五项结构性口径与 §8 九项规划冲突，以代码为准修订 `docs/plan/` 中过时的包络/目录/枚举表述。
3. 确认环境能力（PG 模式、CloudRun、CloudBase Auth 可用性）与资质申请启动时间。

### 若选 A（推荐）：框架侧与消费端并行

| 阶段 | `cloudbaseone` 框架侧 | 消费端（对应 `开发计划.md` M1–M4） |
| --- | --- | --- |
| 1 | 底座：多租户 RLS 上下文辅助、PG 事务/幂等范式、CloudBase Auth 接入、6 角色与权限矩阵骨架、整数分工具、DTO 白名单、限流/熔断/日志与安全响应头、`jobs` 调度范式；补 `cbf types` 契约与文档同步 | M1（第 1–6 周）：消费端租户底座、RLS、角色、Web 骨架；越权用例全拒绝 |
| 2 | 迁出/剥离 `cloudfunctions/{auth,content,product,order,payment,scene,agent}` 与 5 个业务模块；README、`docs/guide-security.md` §10、索引与测试按框架职责回归 | M2（第 7–12 周）：Web 业务闭环 + 商城 6.1、订单/支付/退款、库存/物流、订阅/积分计费、6.1 运费地址 |
| 3 | 框架功能增强（按消费端契约需求反馈，如文件上传配额、定时调度、日志采集） | M3（第 13–20 周）：商城 6.2/6.3、express、官网/单页、文章广告、经营预估、代理商/接龙/客服 |
| 4 | 非功能收口：CLS 日志采集、密钥托管、安全自检门禁 | M4（第 21–29 周）：收银台、桌台点单、打印、外向屏、离线降级、全链路验收 |

### 若选 B：沿用审查稿阶段 1–4，并叠加本报告修正

按审查稿 §5 阶段 1（底座改造）→ 阶段 2（已有 5 模块补齐）→ 阶段 3（新增业务函数与模块）→ 阶段 4（非功能与运维收口）执行，同时以本报告 §2 修正基线数字、§5.4 取消已定稿的「待决策」、§8 同步规划内部冲突。

### 验收门禁

- 代码：`pnpm run typecheck`、`pnpm run lint`、`pnpm run test`（43 文件 / 449 项回归）、`pnpm run cloudbase:build`、`pnpm run cloudbase:verify`。
- 安全：跨租户越权用例全部拒绝；支付/退款/回调/打印/计费幂等用例全通过；RLS 覆盖含认证表在内的全部业务表；异常摘要 info 级可观测。
- 文档：以代码为准同步 `README.md`、`docs/index.md`、`docs/guide-security.md` §10 与 `docs/plan/` 冲突项，不留双口径。

---

## 11. 证据索引

| 主题 | 代码证据 | 规划 / 审查稿证据 |
| --- | --- | --- |
| 函数归属边界 | `cloudbaseone.config.ts`、`cloudfunctions/*`、`.cloudbase/manifest.json` | `项目文件组织规划.md:3,12-13,134-145`、`云函数规划.md:147-167`、`开发规范.md:204`、`代码复用评估.md:16,100,110` |
| 38 模块与 315 端点 | — | `00-模块设计索引.md` §2、`云函数规划.md:11` §1 |
| 认证与会话 | `cloudfunctions/auth/{routes.ts,routes/admin.ts,lib/*}` | `4.14-用户登录与认证模块详细设计.md` |
| 商品/属性/库存/售后 | `cloudfunctions/product/*`、`modules/product/*` | `4.1`、`4.2`、`4.3`、`4.26-商品属性管理`、`4.27` §5 |
| 订单/支付 | `modules/order/*`、`modules/payment/*` | `4.7` §5、`4.8`、`00-需求对齐审计报告.md` §2.1–2.3 |
| 媒体/配置/日志 | `cloudfunctions/content/routes/media.ts`、`cloudfunctions/options/*`、`cloudfunctions/system/*`、`packages/fn/logging*.ts` | `4.4`、`4.15`、`4.16`、`docs/guide-security.md` §10 |
| 多租户与 RLS | `modules/product/middleware/guards.ts`、`modules/product/database/schema/0007_product_domain.sql`、41 份 RLS 迁移 | `总体架构.md` §3–§4、`项目文件组织规划.md` §7/§10、`安全开发规范.md` |
| 前端与权限 | `apps/src/register/router.ts`、`apps/src/pages/`、`packages/contracts/permission.ts` | `Web端方案.md` v1.6、`04-端与场景方案/*`、`开发规范.md` §11–§12 |
| 计划与阻塞 | `README.md`、`.cloudbase/cloudbaserc.json` | `开发计划.md` §1/§6–§9、`README.md` §6 |

---

## 12. 变更记录

| 版本 | 日期 | 内容 |
| --- | --- | --- |
| 0.1 | 2026-12-25 | 首次形成完整缺口审计：以 `docs/plan/` v1.44 为规划基准核对 `cloudbaseone` 代码，揭示职责边界冲突、修正审查稿 8 处事实/口径问题、列出 38 模块/16 函数/数据/页面/权限/安全全维缺口与规划内部 9 项冲突，给出双口径分期与验收门禁 |
