# CloudbaseOne 对 Webian Merchant 规划差异缺口审查

| 元数据 | 值 |
| --- | --- |
| 状态 | 审查稿（用于改造立项，不改动代码） |
| 日期 | 2026-12-25 |
| 审查对象 | `cloudbaseone` 当前代码：10 个源码云函数 + 5 个扩展模块 + 通用底座 |
| 规划基准 | `../webian-merchant-cloudbase/docs/`：38 个功能模块、15 个业务云函数 + `jobs`、四周期开发计划 |
| 事实来源 | 现状以 `cloudbaseone` 代码为准；规划口径以 `webian-merchant-cloudbase/docs/` 为准 |
| 阅读约定 | 规划文档路径均相对 `webian-merchant-cloudbase/docs/`；代码路径均相对 `cloudbaseone/` |

---

## 0. 审查结论

1. **覆盖度**：规划的 38 个功能模块中，`cloudbaseone` 已有同类能力但需要扩展或口径对齐的 **13 个**（全部为 P0），**完全缺失 25 个**（P0 10 个、P1 15 个），按规划口径完全落地的为 **0 个**。
2. **结构性差异优先于功能缺口**：`cloudbaseone` 当前是**固定单租户 + 自建会话/RBAC + `tenant_id TEXT` + `NUMERIC(10,2)` 金额**的业务底座；规划要求**多租户 `tenant_id bigint` + RLS + CloudBase Auth + 6 角色字典 + 整数分**。这五项若不先定口径，后续新增模块都会返工。
3. **云函数归属缺口大**：规划为 15 个业务 Web 函数 + `jobs`（`02-架构与设计/云函数规划.md`），`cloudbaseone` 当前只有 `auth`、`content`、`order`、`payment`、`product`、`scene`、`agent` 这 7 个业务域函数，外加 `options`、`system`、`auditor` 三个框架治理函数；`inventory`、`logistics`、`member`、`marketing`、`service`、`credit`、`dashboard`、`config`、`takeout`、`terminal`、`jobs` 均未建立。
4. **已有模块普遍是「内核先行、外围缺失」**：例如 `product` 已有 SPU/SKU/属性/库存/售后模板，但缺 `sku+store` 库存粒度、盘点/预警/配方 BOM、`mall_visible`、图片引用同步；`payment` 只有微信 APIv3 链路，缺支付宝、自动对账、进件直连；`scene`/`agent` 只完成了商品定价与佣金范围配置，场景主体、短码、接龙、代理商主体与提现均未实施。
5. **前端页面缺口**：后台现有 13 条内置路由 + 15 个扩展模块页面，覆盖商品域、订单、支付/退款/对账、场景商品、代理商范围；规划中会员、营销、优惠券、积分、内容运营、内容审核、评价、搜索、仪表盘、物流、打印、租户积分计费、外卖、系统配置、登录日志等页面均不存在。
6. **改造影响面**：`cloudbaseone` 是通用底座（另有消费端使用），现有约 156 条 HTTP 端点、28 个基础迁移 + 各模块迁移、43 个测试文件 / 449 项测试（2026-12-25 工作日志记录）。触碰多租户、身份、金额与端点命名的改造属于破坏性变更，必须先冻结口径再分批实施，详见第 5、6 节。

---

## 1. 审查范围与方法

| 项 | 说明 |
| --- | --- |
| 规划基线 | `03-功能模块设计/00-模块设计索引.md`（38 模块编号、优先级、职责）、各模块详细设计 §1/§5/§6/§11、`02-架构与设计/云函数规划.md`（函数归属与路由）、`06-工程规范与计划/开发计划.md`（四周期与依赖矩阵） |
| 规划口径 | `02-架构与设计/总体架构.md`（多租户、6 角色）、`项目文件组织规划.md`（目录、数据库契约、命名）、`05-支付安全与运维/安全开发规范.md`（安全红线） |
| 现状取证 | `cloudfunctions/*`、`modules/*/{module.ts,contracts.ts,README.md,database/*}`、`packages/contracts/*`、`cloudbaseone.config.ts`、`apps/src/register/router.ts`、`modules/*/pages/**` |
| 判定标准 | 「部分实现」= 已有同域能力、表或端点，但未覆盖规划职责或契约口径不一致；「完全缺失」= 无端点、无表、无页面、无非目标说明 |

---

## 2. cloudbaseone 现状基线

### 2.1 云函数（10 个源码函数 + 框架自带 `health`）

| 云函数 | 前缀 | 端点数（约） | 承载能力 | 关键位置 |
| --- | --- | ---: | --- | --- |
| `auth` | `/auth` | 19 | 本地账密注册/登录、CloudBase 令牌换票、HttpOnly Cookie 会话、刷新轮换、登出、改密、登录失败封禁、角色与用户管理 | `cloudfunctions/auth/index.ts:41-152`、`routes.ts:114-791`、`routes/admin.ts:191-441` |
| `content` | `/content` | 50 | 公开/管理内容 CRUD、分类标签、媒体库（presign/confirm/Magic Bytes/引用保护）、菜单、自定义类型、静态站点与模板发布回滚 | `cloudfunctions/content/routes/index.ts:20-37`、`routes/media.ts`、`routes/sites/*` |
| `options` | `/options` | 9 | 系统配置 CRUD、类型校验、AES-256-GCM 加密、version CAS、内部播种、公开白名单批量读取；数据存云数据库集合（`cloudfunctions/options/lib/store.ts`），非 PG 表 | `cloudfunctions/options/routes/{admin,public,internal}.ts` |
| `system` | `/system` | 8 | 系统日志/登录日志/告警/审计触发、云资源监控与套餐用量 | `cloudfunctions/system/routes.ts:28-87` |
| `auditor` | 事件 | 0 | 失败审计队列扫描告警、孤儿媒体清理 | `cloudfunctions/auditor/index.ts:23-62` |
| `product` | `/product` | 42 | 分类、品牌、属性组/定义/预设值/分类绑定、SPU/SKU、SKU 模板、售后模板、库存查询/入库/调整/扣减/回滚、价格日志 | `cloudfunctions/product/routes/shared.ts:74-116`、`modules/product/README.md` |
| `order` | `/order` | 5 | 订单七态状态机、明细快照、创建时代扣库存/算佣金、取消退款回补 | `modules/order/order.contracts.ts:23-35`、`cloudfunctions/order/routes/orders.ts` |
| `payment` | `/payment` | 14 | 微信 APIv3 统一下单/查询、支付与退款回调四头验签与三层幂等、退款申请与双人审批、超时关单、对账差异、掩码配置 | `modules/payment/README.md:31-68`、`cloudfunctions/payment/routes/shared.ts:84-98` |
| `scene` | `/scene` | 5 | 场景商品定价、推荐位、独立库存/已售；公开场景商品列表与解析 | `modules/scene/README.md`、`cloudfunctions/scene/routes/shared.ts:65-70` |
| `agent` | `/agent` | 4 | 代理商商品范围与佣金比例配置；公开范围查询 | `modules/agent/README.md`、`cloudfunctions/agent/routes/shared.ts:65-70` |

### 2.2 扩展模块（5 个，均含契约、服务、数据库与后台页面）

| 模块 | 页面数 | 表清单（摘要） | 自述状态 |
| --- | ---: | --- | --- |
| `product` | 9 | `product_categories`、`product_brands`、`product_attribute_groups`、`product_attributes`、`product_attribute_values`、`product_category_attributes`、`products`、`product_skus`、`product_spu_attributes`、`product_stock_logs`、`product_price_logs`、`product_sku_templates`；售后模板并入 `cbos.posts` | 已实施；开放问题：图片与 `upload_relations` 引用同步未建立、评价/审核词/风控告警未纳入 |
| `order` | 1 | `orders`、`order_items`、`agent_sales_records` | 已实施；物流配送模板、运费、快递对接、售后申请单未实施 |
| `payment` | 3 | `payment`、`callback_event`、`refund`、`reconciliation_log`、`tenant_payment_config` | 已实施微信链路；支付宝、日终自动对账、进件直连未实施 |
| `scene` | 1 | `scene_products` | 部分实施；场景主体/短码/访问日志/日销统计、接龙、CSV 导出未实施 |
| `agent` | 1 | `agent_product_scopes` | 部分实施；代理商主体/等级/团队、二级返佣、结算与提现未实施 |

### 2.3 通用底座与前端

- 底座：`apps/src/register/router.ts` 注册 13 条内置路由（仪表盘、内容、媒体、options、日志、用户、角色）+ 扩展模块 15 个页面；`packages/contracts/permission.ts` 声明 16 个通用权限码，各模块另声明 `product:read|update`、`order:read|update`、`payment:read|update`、`scene:read|update`、`agent:read|update`。
- 数据：表位于 `PG_SCHEMA`（默认 `cbos`），全新建库在 `packages/database/schema/`，增量迁移在 `packages/database/migrations/` 及各模块 `database/`；业务访问经 `public` 下 `SECURITY DEFINER` RPC，`cloudsdkone` 的 `RdbService.rpc()` 调用（`cloudfunctions/product/lib/rpc.ts:160-172`）。
- 文档滞后说明：`README.md` 仍写「5 个云函数」，实际源码为 10 个；`docs/guide-security.md` §10 列出了认证/鉴权/限流/日志等未实现项事实表，可作为缺口佐证。

### 2.4 与规划的结构性差异（改造前必须拍板）

| 维度 | cloudbaseone 现状 | Webian Merchant 规划 | 影响面 |
| --- | --- | --- | --- |
| 租户模型 | 固定单租户 `FIXED_TENANT_ID`；`modules/product/middleware/guards.ts` 的 `createTenantGuard` 回填固定租户；业务表 `tenant_id TEXT`（`modules/product/database/schema/0007_product_domain.sql:12`） | 多租户；`tenant_id bigint`；身份推导 `tenant_user`；门店级 `store_user` | 所有业务表、RPC、守卫、页面与测试 |
| RLS | `ENABLE + FORCE RLS`，策略用 `current_setting('app.tenant_id', true)`（`0007_product_domain.sql:188-207`） | 策略用 `current_setting('app.current_tenant')::bigint`，事务内 `SET LOCAL`；应用账号非 owner、无 `BYPASSRLS` | 全部迁移与 RPC 函数 |
| 身份体系 | 自建 `users/roles/permissions` + 本地账密 + 换票会话 + Cookie/CSRF（`cloudfunctions/auth`） | Web 以 CloudBase Auth 为唯一身份源，`session.user.id → tenant_user → tenant_id`；不自建 Token/黑名单；6 角色唯一字典 | `auth` 函数、前端会话链路、权限表 |
| 角色与权限码 | 14 个通用码（`options:*`、`content:*`、`site:*`、`log:read`、`user:*`、`role:*`、`permission:read`）+ 5 个模块 `read/update` | 6 角色（`platform_admin/tenant_owner/store_manager/cashier/finance/support`）与 `{module}:{action}` 字典（含 `system:user`、`system:role`、`system:log`、`config:manage`、`snapshot:manage`、`log:view` 等） | 角色表、守卫、菜单过滤与所有端点 |
| 金额单位 | `NUMERIC(10,2)` 两位小数字符串（如 `product_price_logs`、`products`、订单/支付金额） | 金额一律整数分（后缀 `_cents`），前端不传金额、服务端重算 | 商品、订单、支付、退款、对账全部契约与页面 |
| 端点命名与响应 | 端点按 REST 路径组织（`POST /product/products/upsert`、`GET /system/logs`）；响应为 V4 四字段 `{requestId, code, message, result}`（cloudfunctionone） | 逻辑端点前缀 `admin.* / business.* / public.* / pay.* / auth.* / internal.* / callback.*`；文档 §4/§11 仍写 `success/data/error` 包络 | 端点清单、契约生成、前端 API 封装；文档包络口径需按代码同步 |
| 函数/模块归属 | 云函数按业务域独立（product 内聚商品+库存+属性+售后模板；scene/agent 各自独立）；`options` 承担系统配置、`system` 承担日志监控 | 15 个业务函数 + `jobs`：`inventory` 独立于 `product`；`marketing` 合并场景/代理/小程序码；`service` 合并文件/通知/客服；`config` 统一配置与运维；`product` 含评价/售后模板 | 拆并函数、迁移 RPC 命名空间、调用关系重排 |

---

## 3. 缺口总览

### 3.1 38 模块覆盖度

- **部分实现（13 个，均为 P0 且集中在商品/交易/底座）**：4.1、4.2、4.3、4.4、4.5、4.6、4.7、4.8、4.14、4.15、4.16、4.26（商品属性）、4.27。
- **完全缺失（25 个）**：P0 10 个（4.9、4.10、4.11、4.12、4.13、4.17、4.26 小程序管理、4.28、4.30、4.33）；P1 15 个（4.18、4.19、4.20、4.21、4.22、4.23、4.24、4.25、4.29、4.31、4.32、4.34、4.35、4.36、4.37）。

### 3.2 云函数归属缺口（对照 `02-架构与设计/云函数规划.md`）

| 规划云函数 | 规划承载模块 | cloudbaseone 现状 | 缺口 |
| --- | --- | --- | --- |
| `auth` | 4.14 | 有，但为自建会话/RBAC 口径 | 改造为 CloudBase Auth + 多租户 + 6 角色 + `login_log` PG 化 |
| `product` | 4.1、4.2、4.22、4.26 商品属性、4.27 | 有（4.1/4.2/4.26/4.27 部分） | 口径对齐；补评价（4.22）与 `mall_visible`；售后模板公开端点 |
| `inventory` | 4.3 | 库存内嵌在 `product`（6 端点，SKU 粒度） | 拆出独立函数，补 `sku+store`、入库单、盘点、预警、配方 BOM |
| `order` | 4.7、4.9 | 有 4.7 部分；4.9 无 | 补发货/归因/审批；新增接龙活动与报名支付 |
| `payment` | 4.8 | 有微信链路 | 补支付宝、自动对账、进件直连、分账明确边界 |
| `logistics` | 4.10 | 无 | 新建：Provider、面单、轨迹、回调验签 |
| `member` | 4.18、4.19、4.20、4.21 | 无 | 新建：会员三账本、营销、优惠券、顾客积分 |
| `marketing` | 4.5、4.6、4.36 | `scene`、`agent` 仅雏形 | 合并或并行为 marketing；补场景主体/短码/统计、代理商主体/返佣/提现、小程序码与专属报价 |
| `content` | 4.23、4.24、4.25、4.26 小程序管理 | 有通用 CMS（文章/媒体/静态站点） | 补搜索、热词、收藏、浏览历史；运营位/档位广告/推送；敏感词/风控/告警；`mini_program_item` 与首页模块注册表 |
| `service` | 4.4、4.12、4.13 | 4.4 能力在 `content` 媒体库；4.12/4.13 无 | 新建或演进：文件引用契约对齐、订阅消息、智能客服三级路由 |
| `credit` | 4.28、4.29、4.30 | 无 | 新建：B 端积分账户/发放/消耗/预留回滚/阶梯费用/活动/明细 |
| `dashboard` | 4.11、4.17、4.35 | 仅有 `/system/cloudbase/monitor` 等运维端点 | 新建：经营仪表盘、预拉取聚合与缓存失效、经营预估分析 |
| `config` | 4.15、4.16 | `options` 对应 4.16 部分；`system`/`auditor` 对应 4.15 部分 | 命名与职责收敛（`options`→配置或保留别名）；补历史/回滚/导入导出/连接测试；补快照、操作日志 PG 化、日志导出审计 |
| `takeout` | 4.31 | 无 | 新建：手工录入、渠道账本、OAuth/推送预留、回调、日终对账 |
| `terminal` | 4.32、4.33、4.34、4.37 | 无 | 新建：打印任务/模板、外向屏状态与设备、离线草稿、分级同步 |
| `jobs` | 跨域定时任务 | 无（`auditor` 为事件函数；`/payment/internal/timeout-close` 为管理端点） | 新建 timer/定时任务：超时关单、每日快照、ops 清理、通知发送、日聚合、积分过期、对账、预估计算（`cron` 在 CBF 环境需走 `pg_cron + tencentdb_scf` 方案） |

### 3.3 数据模型与公共能力缺口（按域归纳）

- **底座（规划 4.14 / 4.15 / 4.16）**：`tenant_user`、`store_user`、`login_log`、`display_device`、`system_config`、`config_history`、`data_snapshot`、`operation_log`、`log_export_audit` 均无；现有 `users/roles/permissions` 与云数据库集合（`OPTION_COLLECTIONS.options`、`cb_*` 日志集合）口径不同。4.17 不新增业务表，只需云数据库短 Key 缓存与失效机制。
- **商品与库存**：`sku_store_stock`、`stock_log`、`stock_inbound`、`stock_alert`、`recipe`、`file`、`file_relation` 无；现有 `products/product_skus/product_stock_logs/product_price_logs` 为单仓 SKU 库存与两位小数金额。
- **场景/代理/接龙**：`scene`、`scene_visit_log`、`scene_daily_stats`、`mini_program_codes`、`agent`、`commission_rule`、`agent_level`、`agent_team_relation`、`collection*` 无；现有仅 `scene_products`、`agent_product_scopes` 与 `agent_sales_records`。
- **交易与履约**：`delivery`、`logistics_account`、`print_record` 无；`order_items` 与文档 `order_item` 命名/字段需对齐；`refund` 现在 payment 模块内且无 `after_sale_order`。
- **会员与营销**：`customer`、`identity_link`、`member_point_log`、`signin_record`、`member_benefit_card`、`promotion_activity*`、`coupon_*`、`member_point_balance` 全部无。
- **内容与审核**：`product_review*`、`search_hot_word`、`search_log`、`user_favorite`、`user_browse_history`、`operation_position`、`ad_slot`、`push_task`、`push_record`、`sensitive_word`、`content_audit`、`risk_rule`、`risk_alert`、`mini_program_item` 全部无。
- **计费与端侧**：`credit_*`（8 张表 + `credit_campaign*`）、`channel_*`、`display_*`、`print_*`、`offline_*`、`forecast_snapshot`、`analysis_alert`、`merchant_profile`、`customer_quote*`、`sync_event`、`tenant_sync_config` 全部无。
- **公共能力**：门店/多租户上下文、金额整数分工具、幂等键统一、DTO 白名单、上传配额、分库分域密钥、定时调度（`jobs`）与多实例一致缓存（预拉取/限流/封禁）均未按规划实现。

### 3.4 后台页面缺口

- 已有：仪表盘占位（框架内置 `/`）、内容/媒体/options/日志/用户/角色、商品域 9 页、订单 1 页、支付/退款/对账 3 页、场景商品 1 页、代理商范围 1 页。
- 缺失（对照 `04-端与场景方案/Web端方案.md` 与各模块 §3）：库存/入库/预警/配方、分类与商品之外的商城配置、会员/积分/储值、营销活动、优惠券、顾客积分、评价审核、搜索热词、内容运营（运营位/广告位/推送）、敏感词与风控告警、物流运单与面单、打印模板设计器与打印记录、租户积分计费/活动/明细、外卖手工录入与对账、系统配置历史/快照/操作日志、订阅付费与配额、官网内容管理（可复用 CMS）。
- 规划外的登录/认证页面：`apps/src/pages/Auth` 已存在，但注册初始化与 6 角色租户授权页面不在规划范围内；需按 4.14 调整为 `setup` 引导、租户用户与登录日志页面。

### 3.5 权限码缺口

| 规划权限码（示例） | cloudbaseone 现有最接近项 | 差异 |
| --- | --- | --- |
| `system:user` | `user:manage/read/update/delete` | 命名与粒度不一致；缺少按租户范围限定 |
| `system:role` | `role:read/create/update/delete` | 规划无自定义角色 create/delete；6 角色为固定字典 |
| `system:log` | `log:read` | 缺失登录日志/告警权限区分 |
| `config:manage` | `options:read/update` | 命名不一致；缺配置历史/回滚/导入导出权限 |
| `snapshot:manage` | 无 | 4.15 快照管理完全缺失 |
| `log:view` | `log:read` | 规划中 `log:view`、`system:log`、`log:view`（4.15 §8）需统一为一张矩阵 |
| 模块级 `read/update` | `product:read/update`、`order:read/update`、`payment:read/update`、`scene:read/update`、`agent:read/update` | 规划大量模块级动作（`order:ship`、`credit:*`、`print:*`、`sync:*` 等）未定义 |

### 3.6 38 模块之外的规划项缺口

| 规划项 | 规划位置 | cloudbaseone 现状与缺口 |
| --- | --- | --- |
| 小程序商城 L1（6.1/6.2/6.3） | `01-产品与需求/小程序商城能力规划.md` | 无商城相关表/端点；`customer_address`、`mall_freight_template`、`after_sale_order`、`mall_cart`、`quota_counter` 未建；依赖场景/会员/订单/支付/物流 |
| 收银台、桌台点单与合单、预约时段 | `06-工程规范与计划/开发计划.md` §5.1；`02-架构与设计/门店与履约模型.md` | 无桌台/门店/收银端点与表；框架侧只具备订单状态机底座 |
| 官网五页与租户单页服务端化 | `04-端与场景方案/Web端方案.md` §4.1-4.2 | `content` 有文章/页面/静态站点发布；缺 `site_content`、`pricing_plan`、`public.tenant_page/*`、联系表单 `public.contact_submit`、按档位注入广告 |
| 订阅付费与配额 | `04-端与场景方案/收费模式.md` §2-§4 | 无 `pricing_plan/subscription/quota_counter/invoice` 与付费订单端点 |
| 经营情况四页 | `04-端与场景方案/小程序端能力.md` §6 | 无 `business.*` 经营聚合服务与预聚合表 |
| 定时任务基础设施 | `02-架构与设计/云函数规划.md` §2、§3 | 无 `jobs`；CBF 环境 timer 触发器需改走 `pg_cron + tencentdb_scf` 或云托管 |
| CMS 扩展治理（插件/主题/钩子） | `02-架构与设计/CMS核心框架建设方案.md` | 方案稿待评审；`content` 有内容/媒体/静态站点，无插件清单、钩子总线、主题模板层级 |

---

## 4. 逐模块差异审查

> 优先级取自 `03-功能模块设计/00-模块设计索引.md`；「依赖」取自各模块 §1.4 与 `06-工程规范与计划/开发计划.md` §8。

### 4.1 部分实现模块（13 个，P0）

| 模块 | 规划章节与要点 | cloudbaseone 现状（代码位置） | 缺口与改造落点 | 依赖 / 阻塞 |
| --- | --- | --- | --- | --- |
| 4.1 商品管理 | `03-功能模块设计/4.1-商品管理模块详细设计.md`：SPU→规格组→SKU、编码、上下架、克隆、文件引用、`spu/sku/price_log` | `cloudfunctions/product/routes/products.ts`；`modules/product/README.md`；表 `products/product_skus/product_spu_attributes/product_price_logs/product_sku_templates`；端点 9 组；页面 3 个 | 金额改整数分；补 `mall_visible`、文件引用 `file_relation`、`attributes` 字段映射、公开详情字段白名单；端点契约对齐 `admin.spu.*/admin.sku.*` | 4.2、4.26、4.4、4.3、4.27 |
| 4.2 商品分类 | `4.2-商品分类模块详细设计.md`：两级业务分类树（模型预留无限级）、排序、图标、属性绑定入口 | `modules/product/database/schema/0007_product_domain.sql` 的 `product_categories`；`cloudfunctions/product/routes/catalog.ts`；页面 `modules/product/pages/categories` | 租户化后补两级校验与跨租户隔离；公开分类端点字段对齐（`public.category.tree`）；前端分类页按新口径回归 | 4.1、4.26、4.17 |
| 4.3 库存管理 | `4.3-库存管理模块详细设计.md`：`sku+store` 粒度、CAS 扣减/回补、入库单、盘点、流水、预警、配方 | `cloudfunctions/product/routes/stock.ts`（6 端点）；`product_stock_logs`；`product_stock_deduct/rollback`（`modules/product/README.md` §4.3） | 拆出 `inventory` 云函数与模块；新增 `sku_store_stock/stock_log/stock_inbound/stock_alert/recipe`；补门店维度、移动加权成本、盘点与预警；删除冗余内嵌库存或保留委托 | 4.1、4.7、4.8；阻塞：库存不足支付后处置 |
| 4.4 文件上传 | `4.4-文件上传模块详细设计.md`：云存储直传、Magic Bytes、`file/file_relation` 引用追踪与删除拦截 | `cloudfunctions/content/routes/media.ts:115-287`：presign/confirm/sign/relations/list/get/update/delete；`packages/shared-utils/media-verify.ts:8`；表 `uploads/uploadmeta/upload_relations` | 表名与契约对齐 `file/file_relation` 或提供兼容映射；端点前缀从 `/content/admin/media/*` 归纳到规划 `admin.file.*/business.file.uploadToken/public.file.signedUrl`；补积分配额/存储用量展示 | 4.1、4.2、4.26、4.27 |
| 4.5 场景值分销 | `4.5-场景值分销模块详细设计.md`：6 位全局短码、`scene.resolve`、一次性 `scene_token`、场景看板与访问日志 | `modules/scene/` 仅 `scene_products`；`cloudfunctions/scene/routes/{products,public}.ts`（5 端点） | 新增 `scene` 主表、短码注册与解析、`scene_visit_log`、`scene_daily_stats`、`mini_program_codes`；补场景管理/看板/访问日志/漏斗端点；`scene.resolve` 归 `marketing` 或保留 `scene` | 4.1、4.6、4.7、4.17 |
| 4.6 代理商提成 | `4.6-代理商提成模块详细设计.md`：代理商档案、计佣/冲正、二级下线、返佣周期、提现审核 | `modules/agent/` 仅 `agent_product_scopes`；`cloudfunctions/agent/routes/*`（4 端点）；`agent_sales_records` 在 order 域 | 新增 `agent/agent_level/agent_team_relation/commission_rule`；补入驻/审核/计佣/结算/提现审核/排行/制度说明端点与页面 | 4.5、4.7、4.8、4.12、4.16；阻塞：提现身份证号 |
| 4.7 订单管理 | `4.7-订单管理模块详细设计.md`：订单七态 + 支付子状态分层、发货、退款申请审批、归因固化、超时关单 | `modules/order/order.contracts.ts:23-35`（七态 1-7 已建）；`cloudfunctions/order/routes/{orders,public}.ts`（5 端点）；`orders/order_items/agent_sales_records`；页面 1 个 | 补齐 `admin.order.ship/refundApply/refundAudit`、`business.order.confirmReceive/cancel`；归属固化（租户/门店/场景/代理）；退款拒绝回退 `5→2/5→3/5→4`；表名/字段对齐 `order_item/delivery/refund`；`channel` 枚举补 `COLLECTION/MALL` | 4.1、4.3、4.8、4.10；阻塞：库存不足处置 |
| 4.8 支付（微信+支付宝） | `4.8-微信支付模块详细设计.md`：统一下单、回调三层幂等、多次部分退款累计≤实付、对账、支付宝与进件 | `modules/payment/README.md:31-68`；`cloudfunctions/payment/routes/shared.ts:84-98`（14 端点）；表 `payment/callback_event/refund/reconciliation_log/tenant_payment_config` | 支付宝通道实施（现仅 `ALIPAY` 枚举）；日终拉取账单自动对账与差异闭环；服务商进件/子商户绑定直连；金额整数分；`refund` 与订单退款审批矩阵对齐；`payment` 表与文档字段对齐 | 4.7、4.3；4 条资质类阻塞（服务商资质、平台小程序与商户号绑定、子商户进件、支付宝授权） |
| 4.14 登录与认证 | `4.14-用户登录与认证模块详细设计.md`：CloudBase Auth 唯一身份源、6 角色、租户/门店授权、登录失败锁定、首次初始化 | `cloudfunctions/auth/` 19 端点：`routes.ts:114-791`、`routes/admin.ts:191-441`；自建 `users/roles/permissions` + 本地账密/换票会话 + Cookie/CSRF；`lockout.ts`、`rate-limit.ts`、`login-log.service.ts`；文档库 `cb_*` 日志 | 切换身份模型：`session.user.id → tenant_user → tenant_id`，删除自建 Token 体系；新增 `tenant_user/store_user/login_log/display_device`（PG）；补 `auth.checkSetup/setup/currentUser`、`admin.tenantUser.*`、`admin.role.list/assign`、`admin.loginLogs/loginAlerts`、`internal.loginReport`；6 角色权限矩阵替代 16 个通用码；首次部署引导 `platform_admin` | 4.16、4.15；阻塞：openid 采集与隐私措辞 |
| 4.15 系统运维 | `4.15-系统运维模块详细设计.md`：数据快照、三类日志、Diff、保留期、导出审计 | `cloudfunctions/system/routes.ts:28-87`（8 端点：日志/登录日志/告警/审计/监控）；`cloudfunctions/auditor/index.ts:23-62`；日志落文档库集合 `cb_*`（`packages/fn/logging-store.ts`）；已有 6 个月清理 `system/lib/log.service.ts` | 新增 `data_snapshot/operation_log/log_export_audit`（PG）；快照创建/列表/详情/删除/恢复与云存储对象；操作日志多租户、`before/after` Diff 脱敏落 PG；补 `admin.snapshot.*`、`admin.operationLogs*`、日志导出与审计；定时快照/清理归 `jobs` | 4.16、4.14 |
| 4.16 系统配置 | `4.16-系统配置模块详细设计.md`：分组动态配置、类型校验、版本切换、历史回滚、密钥分域、运行期刷新 | `cloudfunctions/options/routes/{admin,public,internal}.ts`（9 端点）；`options/lib/secret.service.ts`（AES-256-GCM）；`store.ts` 的 version CAS；数据存云数据库集合（`store.ts` 的 `OPTION_COLLECTIONS.options`），无 PG 表 | 改为或对齐 PG `system_config/config_history`（规划要求 PG + RLS）；补 `history/rollback/import/export/testConnection` 与 `public.config.publicList`；secret 脱敏策略与「凭证不入配置表」边界复核；分组白名单对齐 16 组；运行期公开白名单缓存与失效 | 4.4、4.8、4.15；阻塞：加密密钥托管与轮换 |
| 4.26 商品属性管理 | `4.26-商品属性管理模块详细设计.md`：品牌、属性分组/定义/预设值、分类绑定、SPU 赋值 | `modules/product/`：`product_brands/product_attribute_groups/product_attributes/product_attribute_values/product_category_attributes/product_spu_attributes`；页面 `brands/attributes`；端点见 `cloudfunctions/product/routes/shared.ts:74-82` | 基本齐全；需按多租户/整数分口径复核；补公开筛选选项 `public.attribute.filterOptions` 与搜索/预拉取联动；属性删除守卫与分类绑定已有 | 4.1、4.2、4.4、4.23、4.17 |
| 4.27 售后模板 | `4.27-售后模板模块详细设计.md`：Markdown 售后说明模板、商品关联与图片引用 | `modules/product/README.md`：复用 `ContentPage`，`post_type='aftersale_template'`；端点 `/product/aftersale-templates/list`、`product_aftersale_template_*`；`migrations/0047_aftersale_template_content.sql` | 规划表名 `aftersale_template` 与当前 `posts` 方案需决策统一；补公开读取 `public.aftersaleTemplate.get`、模板图片 `file_relation` 引用、状态机与选项接口 | 4.1、4.4 |

### 4.2 完全缺失的 P0 模块（10 个）

| 模块 | 规划章节与要点 | cloudbaseone 现状 | 缺口与改造落点 | 依赖 / 阻塞 |
| --- | --- | --- | --- | --- |
| 4.9 收款接龙 | `4.9-收款接龙模块详细设计.md`：活动配置、报名信息、支付、CSV 导出、限购；支付成功生成 `orders(channel=COLLECTION)` | 无；`modules/scene/README.md` §1.3 明确接龙活动/记录/CSV 未实施 | 新增 `collection/collection_item/collection_record`；`admin.collection.*`、`business.collection.*`、`pay.collectionCallback`；归 `order` 或 `marketing` 需决策 | 4.5、4.8、4.7；阻塞：导出手机号授权 |
| 4.10 物流 | `4.10-物流模块详细设计.md`：快递/即时配送 Provider、面单、回调验签 + 5 分钟防重放、轨迹 | 无；`modules/order/README.md` §1.3 明确物流配送模板与快递对接未实施 | 新建 `logistics` 云函数与模块；表 `delivery/logistics_account/print_record`；16 组端点；回调独立验签 | 4.7、4.12 |
| 4.11 仪表盘 | `4.11-仪表盘模块详细设计.md`：待办/成交/趋势/排行、三层数据策略、小程序数据分析 | 无业务仪表盘；仅有 `/system/cloudbase/monitor` 与用量 | 新建 `dashboard` 云函数；表 `daily_stats/mini_program_stats/inventory_health_snapshot`；本轮 `admin.dashboard.*` 与 `internal.miniprogram.sync/dailyStats.snapshot`；前端仪表盘页替换占位 | 4.7、4.8、4.6、4.3；阻塞：共享 AppID 数据分析维度 |
| 4.12 小程序通知 | `4.12-小程序通知模块详细设计.md`：订阅消息模板、触发场景、幂等与发送记录 | 无 | 新建 `service`（或独立）端点 `admin.notify.templates/records/retry`、`internal.notify.send`；表 `notification_record/notify_template_config`；发送任务归 `jobs` | 4.7、4.8、4.10、4.9 |
| 4.13 智能客服 | `4.13-智能客服模块详细设计.md`：题库→CloudBase AI→人工三级路由、租户绑定与配额 | 无 | 新建客服模块/云函数；表 `cs_session/cs_session_context/cs_message/ai_call_record/wx_cs_account`；`business.cs.*/admin.cs.*/callback.wxcs`；AI 调用接 `cloudfunctionone` 的 AI 封装或 `cloudsdkone` AIService | 4.5、4.7、4.16、4.25；阻塞：CloudBase AI 配额 |
| 4.17 数据预拉取 | `4.17-数据预拉取模块详细设计.md`：单请求聚合、模块白名单、缓存与失效、场景差异化 | 无 | 新建 `dashboard`（预拉取）端点 `business.prefetch/public.prefetch/admin.prefetch.invalidate`；云数据库短 Key 缓存 `prefetch:*` 与版本号；依赖 `scene.resolve`、分类/商品/配置/通知已就绪 | 4.2、4.1、4.5、4.12、4.16、4.26 小程序管理 |
| 4.26 小程序管理 | `4.26-小程序管理模块详细设计.md`：`mini_program_item` 统一内容表、首页模块注册表、公告、预加载 | 无；`content` 仅通用文章/菜单/静态站点，非小程序内容模型 | 在 `content` 或独立模块新增 `mini_program_item`、首页模块注册表与公告；端点 `admin.miniprogram.*/public.miniprogram.*`；复用媒体库与静态发布 | 4.4、4.17、4.16 |
| 4.28 租户积分计费 | `4.28-租户积分计费模块详细设计.md`：B 端计费积分、预留/提交/回滚、优先级、阶梯费用、加量包 | 无 | 新建 `credit` 云函数与模块；8 张 `credit_*` 表；`internal.credit.*`、`admin.credit.*`；与 4.21 顾客积分账本隔离 | 4.14、4.16、4.7、4.8、4.13、4.10、4.17；2 条阻塞 |
| 4.30 积分明细 | `4.30-积分明细模块详细设计.md`：余额概览、逐笔流水、来源分布、趋势、CSV 导出 | 无 | 只读接口 `admin.credit.balance/campaignList/ledger/trend/export/ledgerPlatform`；前端积分明细页；前端不计算余额 | 4.28、4.29、4.14 |
| 4.33 打印 | `4.33-打印模块详细设计.md`：小票 TCP 9100 / 杯贴 BLE、任务幂等、模板版本与补打审计 | 无；`modules/order/README.md` 未实施打印 | 新建 `terminal` 云函数与模块；表 `print_task/print_record/print_template/printer_config`；`internal.print.createTask`、`business.print.pending/report/reprint`、`admin.print.config/templates/mallOrderData`；云存储内容快照；前端模板设计器与打印记录页 | 4.7、4.8、4.16、4.4 |

### 4.3 完全缺失的 P1 模块（15 个）

| 模块 | 规划章节与要点 | cloudbaseone 现状 | 缺口与改造落点 | 依赖 / 阻塞 |
| --- | --- | --- | --- | --- |
| 4.18 会员体系 | `4.18-会员体系模块详细设计.md`：openid 识别、成长值/积分/储值三账本、等级、签到、隐私注销 | 无 | 新建 `member` 云函数与模块；表 `customer/identity_link/member_point_log/signin_record/member_benefit_card`；`business.member.*`、`admin.member.*`、`internal.member.*` | 4.14、4.20、4.21、4.7、4.8；3 条阻塞 |
| 4.19 营销工具 | `4.19-营销工具模块详细设计.md`：满减/满折/包邮/充值赠送与叠加顺序 | 无 | 在 `member` 新增 `promotion_activity/promotion_hit_log/recharge_gift_config` 与 `admin.promotion.*/business.promotion.applicable/internal.promotion.calc` | 4.20、4.21、4.18、4.7；秒杀/拼团/砍价不纳入 v1 |
| 4.20 优惠券系统 | `4.20-优惠券系统详细设计.md`：券模板、发放、领取校验、核销、退款回退、过期统计 | 无 | 表 `coupon_template/user_coupon/coupon_log`；`admin.coupon.*/business.coupon.*/internal.coupon.*`；场景专属券 | 4.18、4.21、4.5、4.7；2 条阻塞 |
| 4.21 积分系统 | `4.21-积分系统详细设计.md`：顾客积分获取/过期/抵现/逆向回退与签到 | 无 | 表 `member_point_log/member_point_balance/signin_record`；`business.point.*/admin.point.*/internal.point.*`；与 4.28–4.30 隔离 | 4.18、4.20、4.19、4.7；阻塞：积分倍率与有效期 |
| 4.22 商品评价 | `4.22-商品评价模块详细设计.md`：评分图文评价、追评、回复、审核与统计 | 无；`cloudfunctions/content/routes/posts.ts:68-75` 评论接口固定返回空列表 | 需明确归 `product`（规划）还是 `content`（现有 CMS）；新增 `product_review/review_image/review_reply/review_stats` 与 9 组端点 | 4.7、4.25、4.4、4.1 |
| 4.23 搜索与推荐 | `4.23-搜索与推荐模块详细设计.md`：关键词搜索、热词、收藏、浏览历史、多维筛选 | 无；`product` 仅有后台商品列表筛选 | 在 `content` 新增 `search_hot_word/search_log/user_favorite/user_browse_history`；`public.search.*/business.search.cashier/business.favorite.*/business.history.*/admin.search.stats`；PG 搜索即可 | 4.1、4.26、4.5、4.17 |
| 4.24 内容运营 | `4.24-内容运营模块详细设计.md`：运营位/广告位、档位广告服务端注入、推送任务与效果统计 | 无；`content` 仅文章/菜单/静态站点 | 新增 `operation_position/ad_slot/push_task/push_record/position_stats`；`admin.content.*/public.content.*/internal.push.dispatch`；需与订阅档位联动 | 4.26 小程序管理、4.12、4.28 |
| 4.25 内容审核 | `4.25-内容审核模块详细设计.md`：敏感词库、评价/内容审核、风控规则、告警、导出脱敏与审计 | 无；`modules/product/README.md` §11 明确评价/审核词/风控告警未纳入 | 新增 `sensitive_word/content_audit/risk_rule/risk_alert`；`admin.audit.*/internal.audit.check/riskScan`；接入评价、代理商、接龙、客服 | 4.22、4.7、4.6、4.9、4.13、4.24、4.15；阻塞：风控阈值 |
| 4.29 积分活动 | `4.29-积分活动模块详细设计.md`：活动配置框架、每日登录赠送、幂等防刷与预算保护 | 无 | `credit_campaign/credit_campaign_claim`；`internal.credit.triggerCampaign`、`admin.credit.campaignList/CRUD/Stats`；本期仅 `DAILY_LOGIN` | 4.28、4.14、4.30 |
| 4.31 外卖接入 | `4.31-外卖接入模块详细设计.md`：v1.0 手工录入、渠道账本、OAuth/推送预留、日终对账 | 无 | 新建 `takeout` 云函数；扩展 `orders/order_item`，新增 `channel_refund/channel_auth/channel_reconcile_diff`；`admin.takeout.*/callback.takeout` | 4.7、4.8、4.3、4.10、4.33；阻塞：美团服务商资质 |
| 4.32 外向屏 | `4.32-外向屏模块详细设计.md`：独立 H5 + CloudRun WebSocket、三态显示、动态二维码、设备身份 | 无；CloudRun 与 H5 属业务消费端项目 | 云函数侧新建 `terminal` 端点 `admin.display.bind/state/materials`、`internal.display.push`、`public.display.connect`；表 `display_device/display_state/display_material`；CloudRun WS 服务不在 cloudbaseone 范围（需与消费端项目约定） | 4.7、4.8、4.24、4.4；阻塞：CloudRun 最小实例 |
| 4.34 离线降级收银 | `4.34-离线降级收银模块详细设计.md`：本地选品收款草稿、`client_event_id` 幂等补录、异常三态 | 无 | 表 `offline_draft/offline_sync_log`；`business.offline.*/admin.offline.approve/internal.offline.sweep`；本地缓存与端侧在消费端 | 4.7、4.8、4.3、4.33 |
| 4.35 经营预估与分析 | `4.35-经营预估与分析模块详细设计.md`：库存/财务预测、实际对比、异常识别、统一 DTO | 无 | `forecast_snapshot/analysis_alert/forecast_deviation_reason`；`business.forecast.get`、`admin.forecast.reason`、`admin.forecast.export`、`internal.forecast.compute`；与 4.11 共用 `dashboard` | 4.1、4.3、4.7、4.11、4.16 |
| 4.36 小程序码与专属报价 | `4.36-小程序码与专属报价模块详细设计.md`：商户展示页、客户专属价、全局短码与 `scene.resolve` | 无；`scene` 仅有 `scene_products` | 表 `mini_program_codes/merchant_profile/merchant_showcase/customer_quote/customer_quote_item`；`admin.quote.*/public.quote.resolve/business.quote.csBind`；`CUSTOMER_QUOTE` 场景类型 | 4.5、4.1、4.7、4.13、4.4 |
| 4.37 分级数据同步 | `4.37-分级数据同步模块详细设计.md`：强一致/可延迟/只读三级、本地队列、批量幂等落库 | 无 | `sync_event/tenant_sync_config`；`business.sync.push/status/admin.sync.config/internal.sync.reconcile`；与离线降级边界保持分离 | 4.16、4.1、4.36、4.33 |

---

## 5. 建议改造分期（以 cloudbaseone 为改造对象）

### 阶段 0：口径决策与基线冻结（开工前）

| 决策项 | 建议 | 影响 |
| --- | --- | --- |
| 多租户改造方式 | 在 `cloudbaseone` 建立租户底座（`tenant`/`tenant_user`/`store_user`），业务表统一 `tenant_id bigint`，RPC 传入服务端推导租户并 `SET LOCAL app.current_tenant`；同步重写受影响迁移与守卫 | 现有 5 模块、28 个迁移、约 156 端点、43 个测试文件 |
| 身份体系 | 按文档切换为 CloudBase Auth：`session.user.id → tenant_user`，6 角色固定字典；删除自建本地账密/换票会话或降为框架调试能力 | `cloudfunctions/auth`、前端登录/SDK、Cookie/CSRF |
| 金额单位 | 统一整数分 `_cents`；商品、订单、支付、退款、对账价格字段与契约全量改写 | `product/order/payment` 表、RPC、页面、测试 |
| 端点命名与包络 | 端点语义采用 `admin.*/business.*/public.*/pay.*/auth.*/internal.*`；响应继续采用 V4 四字段并在框架文档同步修订 `webian-merchant-cloudbase` 中旧的 `success/data/error` 描述 | 前端 API 封装、`cbf types` 契约、文档 |
| 模块/函数拆分 | 按规划评估 `inventory` 独立、`marketing` 合并场景/代理/小程序码、`service` 合并文件/通知/客服、`config` 承接 `options+system+auditor`；或保留现有内聚结构并反向修订业务文档（需拍板） | 函数目录、路由、迁移命名空间、调用关系 |
| 端侧边界 | `cloudbaseone` 负责云函数/后台/契约；小程序、CloudRun（外向屏 WS）、打印机/BLE、本地离线队列归消费端项目 | 避免把端侧代码塞进通用框架 |

### 阶段 1：底座改造（对应开发计划周期一 M1）

- 交付：多租户 RLS 底座、6 角色与 `{module}:{action}` 权限矩阵、CloudBase Auth 会话接入、整数分金额工具、统一 DTO 白名单、`config`（4.16）与 `system/config`（4.15 admin 部分）端点、基础 `jobs` 定时方案验证。
- 涉及改造：`cloudfunctions/auth`、`cloudfunctions/options`、`cloudfunctions/system`、`packages/database/schema|migrations`、`packages/contracts/*`、`modules/*/middleware/*`、`modules/*/database/*`。
- 验收：跨租户越权用例全部拒绝；`pnpm run typecheck/lint/test/cloudbase:build/cloudbase:verify` 通过；现有 5 模块在租户口径下回归通过。

### 阶段 2：已有 5 模块补齐（对应周期一后段–周期二）

- 范围：4.1 商品、4.2 分类、4.3 库存（独立 `inventory`）、4.4 文件（媒体库契约对齐）、4.26 商品属性、4.27 售后模板、4.7 订单补齐、4.8 支付补齐（支付宝/对账/进件）、4.5/4.6 场景与代理商补齐、4.33 打印基础表与契约预留。
- 产出：补齐的端点、迁移、页面与单元测试；`product` 补公开端点、`mall_visible`、文件引用；`payment` 补支付宝与日终对账任务；`scene`/`agent` 补主体与结算。
- 验收：商品到支付的完整后台闭环；退款多次部分退款累计≤实付；跨租户越权与幂等用例全通过。

### 阶段 3：新增业务函数与模块（对应周期二–周期三）

建议顺序按依赖链（与 `06-工程规范与计划/开发计划.md` §8 一致）：
1. `inventory`（若阶段 2 未拆出）→ `order` 4.9 接龙 → `logistics` 4.10 → `service` 4.4/4.12 → `content` 4.23/4.24/4.25/4.26 小程序管理 → `member` 4.18–4.21 → `marketing` 4.5/4.6/4.36 → `credit` 4.28–4.30 → `dashboard` 4.11/4.17/4.35 → `takeout` 4.31 → `terminal` 4.32–4.34/4.37 → `jobs`。
2. 每新增一个函数同步：`function.config.ts`、`cloudfunctions/<name>/`、`modules/<name>/`（如带后台页）、`packages/contracts` 或模块契约、数据库 `schema/` 与 `migrations/`、测试、`docs/guide-standards.md` 与权限清单。

### 阶段 4：非功能与运维收口

- `jobs` 定时任务：在 CBF 环境按 `cloudfunctionone/docs/使用文档.md` 采用 `pg_cron + tencentdb_scf` 或云托管调度，梳理超时关单、每日快照、日志清理、通知分发、日聚合、积分过期。
- 安全：审计日志脱敏与保留期、导出审计与限流、密钥分域核验、SSRF 防护（连接测试）、PII 单独同意与注销（会员/地址）。
- 文档：以代码为准同步 `README.md`（当前仍写 5 个云函数）、`docs/guide-standards.md`、`docs/guide-security.md` 未实现项事实表；补各模块 README 的未实施项清单。

---

## 6. 阻塞与开放决策汇总

| 类型 | 事项 | 影响模块 | 建议处置 |
| --- | --- | --- | --- |
| 架构决策 | cloudbaseone 从固定单租户升级为多租户是否保持对既有消费端兼容 | 全部 | 在阶段 0 拍板；若存在其他消费端，优先以框架扩展能力或大版本方式实施，禁止双口径长期并存 |
| 架构决策 | 自建会话/RBAC 与 CloudBase Auth + 6 角色的取舍 | 4.14、前端 | 以规划为准切换 CloudBase Auth，删除自建 Token；保留本地登录仅作为开发调试可选能力时需隔离 |
| 架构决策 | 金额整数分改造范围（涉及存量数据与所有页面） | 4.1、4.3、4.7、4.8、4.28 | 阶段 0 决定是否重写迁移与 RPC；不做运行时兼容层 |
| 函数归属 | `options` 是否更名为 `config`；`system`/`auditor` 是否并入 `config`；库存是否从 `product` 拆出 `inventory` | 4.3、4.15、4.16 | 阶段 0 定边界，同步 `云函数规划.md` 与 `docs/index.md` |
| 保留/新增 | 4.27 售后模板继续复用 `posts(post_type='aftersale_template')` 还是改为 `aftersale_template` 表 | 4.27 | 结合 4.24/4.26 内容模型统一评审 |
| 资质阻塞 | 微信支付服务商资质、平台小程序与商户号绑定、子商户进件、支付宝第三方应用授权 | 4.8、4.9、4.28、4.31 | 阶段 1 启动申请；先做契约与 mock 链路 |
| 产品/财务 | 库存不足支付后处置 | 4.3、4.7、4.8 | 阶段 2 开工前拍板 |
| 法务/PIPL | openid 采集与隐私措辞、提现身份证号、接龙手机号导出、储值退款协议 | 4.6、4.9、4.14、4.18 | 对应模块开工前完成 |
| 环境/配额 | CloudBase PG、CloudRun 最小实例、CloudBase AI 配额、共享 AppID 数据分析维度 | 4.11、4.13、4.32 | 阶段 1 环境确认单 |
| 运营数值 | 等级阈值、积分比例与有效期、充值赠送上限、券与积分同享、风控阈值、Token/图片单价 | 4.18–4.21、4.25、4.28 | 结构先行，数值上线前确认 |

---

## 7. 证据索引（现状代码 / 规划文档）

| 主题 | cloudbaseone 代码 | 规划文档 |
| --- | --- | --- |
| 38 模块清单与优先级 | — | `webian-merchant-cloudbase/docs/03-功能模块设计/00-模块设计索引.md` |
| 云函数清单与路由 | `cloudfunctions/*`、`.cloudbase/manifest.json` | `webian-merchant-cloudbase/docs/02-架构与设计/云函数规划.md` |
| 认证与会话 | `cloudfunctions/auth/{index.ts,routes.ts,routes/admin.ts,lib/*}` | `.../03-功能模块设计/4.14-用户登录与认证模块详细设计.md` |
| 商品/属性/库存/售后模板 | `cloudfunctions/product/*`、`modules/product/*` | `4.1`、`4.2`、`4.3`、`4.26-商品属性管理`、`4.27` |
| 订单 | `cloudfunctions/order/*`、`modules/order/*` | `4.7`、`4.9` |
| 支付 | `cloudfunctions/payment/*`、`modules/payment/*` | `4.8-微信支付模块详细设计.md` |
| 媒体库 | `cloudfunctions/content/routes/media.ts`、`packages/shared-utils/media-verify.ts` | `4.4-文件上传模块详细设计.md` |
| 系统配置 | `cloudfunctions/options/*` | `4.16-系统配置模块详细设计.md` |
| 日志与审计 | `cloudfunctions/system/*`、`cloudfunctions/auditor/*`、`packages/fn/logging*.ts` | `4.15-系统运维模块详细设计.md` |
| 多租户与 RLS 现状 | `modules/product/middleware/guards.ts`、`modules/product/database/schema/0007_product_domain.sql` | `02-架构与设计/总体架构.md` §3-§4、`05-支付安全与运维/安全开发规范.md` |
| 安全未实现事实表 | `docs/guide-security.md` §10 | `05-支付安全与运维/安全开发规范.md` |
| 四周期与依赖矩阵 | — | `webian-merchant-cloudbase/docs/06-工程规范与计划/开发计划.md` §1、§8 |
| 计费与订阅 | 无 | `4.28`、`4.29`、`4.30`、`04-端与场景方案/收费模式.md` |
| 商城与端侧 | 无 | `01-产品与需求/小程序商城能力规划.md`、`04-端与场景方案/*` |

---

## 8. 变更记录

| 版本 | 日期 | 内容 |
| --- | --- | --- |
| 0.1 | 2026-12-25 | 首次形成差异缺口审查稿：覆盖 38 个规划模块、云函数/数据/页面/权限缺口、改造分期与待决策项 |
