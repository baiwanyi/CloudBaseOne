# 阶段 1 验收单（M1 底座可用）

| 元数据 | 值 |
| --- | --- |
| 状态 | 自动化门禁通过；1.7 与 1.9 部分任务未实施，人工交互项待复核（见 §5、§6） |
| 版本 | 1.0 |
| 日期 | 2026-12-26 |
| 适用范围 | `docs/development-plan-merchant-platform.md` §5 阶段 1（任务 1.1–1.10）与 §5.3 M1 门禁 |
| 验收对象 | 线上环境 `cloudbaseone-d1goqvyky371438e7` 与当前仓库代码（以代码实际实现为准） |
| 证据来源 | 2026-12-26 自动化命令输出、线上 SQL 查询、`__tests__/` 单元测试与本单第 2–5 节 |

---

## 1. 验收范围与方法

1. **自动化门禁**：执行 `pnpm run typecheck`、`pnpm run lint`、`pnpm run test`、`pnpm run cloudbase:build`、`pnpm run cloudbase:verify`。
2. **门禁用例**：新增 `__tests__/stage1-acceptance.test.ts`（8 项），覆盖云函数入口 V4 包络与安全头、会话守卫权限码常量、schema 租户表 RLS 静态覆盖、`upload_relations` RLS 补丁、金额列 BIGINT 与 numeric 比率列、模块权限码与全局权限码表一致、商品/订单/会员列表忽略请求体 `tenantId`。
3. **线上数据核验**：通过 CloudBase CLI `db execute` 查询 `pg_class`、`pg_policies`、`information_schema.columns`、`schema_migrations` 与 `tenant_user`。
4. **线上冒烟**：复用 0.15–0.22 批次的线上验证记录（公开接口、商品/订单/会员鉴权与账本写入、静态托管 200）。
5. **人工交互项**：按项目约定不做界面截图；Web 后台登录与建档、上下架、库存调整的浏览器交互由用户手工复核（见 §4）。

---

## 2. 自动化命令结果

| 检查项 | 命令 | 结果 | 说明 |
| --- | --- | --- | --- |
| 类型检查 | `pnpm run typecheck` | 通过 | `tsc6 --noEmit` 无错误 |
| ESLint | `pnpm run lint` | 通过（0 error） | 14 项既有 warning（React Hook 依赖、Fast Refresh 提示），无新增错误 |
| 单元测试 | `pnpm run test` | 通过 | 45 文件 338 项全部通过（新增验收测试 8 项） |
| 云函数构建 | `pnpm run cloudbase:build` | 通过 | 生成 12 个函数产物（11 个源码函数 + 框架 `health`） |
| 产物自检 | `pnpm run cloudbase:verify` | 通过 | 12 个函数，失败 0 项 |

新增验收测试逐项结果（`__tests__/stage1-acceptance.test.ts`）：

| # | 用例 | 结果 |
| --- | --- | --- |
| 1 | 全部 HTTP 函数声明同名配置、挂载同名路径并统一 V4 包络、安全头与完成日志 | 通过 |
| 2 | 会话权限守卫的权限码均经常量传入而非字符串字面量 | 通过 |
| 3 | 全部含 `tenant_id` 的业务表在 schema 中启用 RLS 并具备 `tenant_isolation` 策略 | 通过 |
| 4 | `upload_relations` 具备可重复执行的 RLS 补丁迁移 | 通过 |
| 5 | 业务表金额列一律 BIGINT 整数分，numeric 仅用于比率列 | 通过 |
| 6 | 模块契约中的权限码均登记在全局权限码表 | 通过 |
| 7 | 商品与订单列表忽略请求体 `tenantId`，仅使用身份租户 | 通过 |
| 8 | 会员列表忽略请求体 `tenantId`，仅使用身份租户 | 通过 |

---

## 3. 任务验收明细

| 任务 | 计划产出核对 | 验收证据 | 结论 |
| --- | --- | --- | --- |
| 1.1 全局中间件与包络统一 | 10 个 HTTP 函数统一 V4 四字段包络、安全响应头、`X-Request-Id` 与错误归一；`auditor` 为事件函数无 HTTP 包络 | `stage1-acceptance.test.ts` 用例 1–2；各函数 `index.ts` 使用 `API_SECURITY_HEADERS`、`withRequestIdHeader`、`createEnvelopeNormalizer`、`shouldAwaitCompletion`；线上接口返回 `{requestId, result}` 或 `{requestId, code, message}` | 通过 |
| 1.2 租户与身份底座 | `tenant/tenant_user/store_user/login_log`、Bearer 身份解析、6 角色与 `{module}:{action}` 权限守卫、旧登录体系退役 | `schema/0010_tenant_auth_domain.sql`、`0011_tenant_auth_rpc.sql`、`migrations/0051_retire_legacy_auth.sql`；`packages/fn/tenant-auth.ts`、`tenant-session.ts`；`packages/contracts/permission.ts`（20 权限码）；线上 `tenant_user` 活跃 1 条、`schema_migrations` 已登记 0051 | 通过 |
| 1.3 RLS 与金额全量重写 | 全表租户隔离与金额整数分 | 线上 51 张 `cbos` 表中 49 张启用 ENABLE + FORCE RLS 且具备 `tenant_isolation` 策略（其余 2 张为无 `tenant_id` 的 `tenant` 与系统表 `schema_migrations`）；`upload_relations` 缺口由 `0059_upload_relations_rls.sql` 补齐并登记；线上 numeric 列仅 `commission_rate`、`discount_rate`、`point_rate` 四个比率列；业务金额列为 BIGINT `_cents`（`migrations/0052_amount_cents.sql`） | 通过（附注：表 owner 与 `service_role` 具 `rolbypassrls`，运行态隔离依赖显式 `tenant_id` 过滤，见 §5） |
| 1.4 Web 骨架 | Vite + React 19 + Tailwind 4 + shadcn、后台布局、路由守卫与权限菜单 | `apps/src/layouts/{AppSidebar,AppHeader}.tsx`、`apps/src/register/router.ts`、`packages/register/aggregate.ts`；商品/订单/会员模块页面与公开菜单接口返回 26 条菜单（含 `/member/members`）；静态托管线上 200 | 通过（浏览器交互待人工复核） |
| 1.5 `config` 底座 | PG 配置表与 RPC、CAS、加密与公开白名单 | `schema/0012_config_domain.sql`、`0013_config_rpc.sql`；`options` 云函数切换 PG 存储并保留 `/options/admin`、`/options/public/batch`、`/options/internal/*` 路由（按用户指令不更名 `config`）；线上 `system_config` 21 项预设、自定义配置 CRUD 与 CAS 409 已验证 | 部分通过（保留 `/options`，未按计划更名为 `cloudfunctions/config` 与 `admin.config.*`） |
| 1.6 商品主数据 | SPU/SKU/分类/品牌/属性/库存基础与商城字段 | `modules/product/`、`cloudfunctions/product/`；`migrations/0055_product_mall_fields.sql`；批次 0.17、0.20 线上冒烟 `product_upsert`、`product_get`、`product_clone` 与 `/product/public/products/list` 200；页面与路由守卫测试通过 | 通过（`file_relation` 引用同步属阶段 2.5） |
| 1.7 库存基础 | 新建 `cloudfunctions/inventory/`、`sku_store_stock`、`stock_log`、`unit_cost_cents` 与移动加权成本、stock 路由迁出 | 仓库无 `cloudfunctions/inventory/`；无 `sku_store_stock`、`stock_log`、`unit_cost_cents` 表；库存仍在 `product`（`/product/stock/*`，SKU 单库存口径）；依赖门店主数据 `store` 表尚未落地 | 未实施（阻塞：门店主数据） |
| 1.8 会员基础账本 | `cloudfunctions/member/`、`modules/member/`、三条独立账本与幂等写入 | `0014_member_domain.sql`、`0015_member_rpc.sql`、`0016_member_read_rpc.sql`；`cloudfunctions/member/` 8 条端点；`modules/member/` 列表/详情/流水分页；批次 0.22 线上冒烟建档、三账本幂等、422 余额不足与读模型汇总通过；`__tests__/member-function.test.ts`、`member-domain.test.ts` | 通过（顾客端 `business.member.*` 待小程序登录态） |
| 1.9 订单状态机与支付底座 | `orders` 七态、支付底座、`scene.resolve` 与 `cloudfunctions/marketing/` | `cloudfunctions/order/`（列表/详情/创建/流转，七态与库存扣减回滚）、`cloudfunctions/payment/`（支付记录/回调/退款）；但全仓无 `scene.resolve` 实现、无 `mini_program_codes` 注册表、无 `cloudfunctions/marketing/`；`business.order.*` 与 `pay.*` 端点未按规划形态新增 | 部分通过（`scene.resolve` 与 `marketing` 未实施，阻塞：门店与多业务实体依赖、小程序 openid 登录态） |
| 1.10 测试与验收 | 阶段单测、契约包络/RLS/鉴权/场景解析测试与《阶段验收单》 | 本验收单与 `__tests__/stage1-acceptance.test.ts`（8 项）；现有 45 个测试文件 338 项全通过（含会员账本、商品状态机、租户身份、权限矩阵、配置域等）；场景解析集成测试随 `scene.resolve` 未实施而缺失 | 部分通过（场景解析测试随 1.9 遗留） |

---

## 4. M1 门禁核对

| 门禁项 | 证据 | 结论 |
| --- | --- | --- |
| 云开发账号可登录 Web 后台 | 线上 `/auth/currentUser` 未鉴权 401、Bearer 身份链路与租户解析测试通过、静态托管 200 | 代码与接口层通过；浏览器登录交互待用户手工确认 |
| 完成分类 → 规格 → 商品建档 | 批次 0.20 线上 SQL 冒烟 `product_upsert`、`product_get`、`product_clone`；`__tests__/product.test.ts` 通过 | 接口层通过；页面交互待用户手工确认 |
| 上下架与库存调整生效 | `product_status` 状态更新路由与测试通过；库存调整沿用 `/product/stock/adjust`（SKU 单库存口径） | 现有口径通过；4.3 目标口径（SKU + 门店）因 1.7 未实施未达标 |
| 跨租户越权用例全部拒绝 | `stage1-acceptance.test.ts` 用例 3、7、8；`tenant-routes.test.ts`、`member-function.test.ts` 的 401/403 用例；RLS 策略静态覆盖 | 通过（入参隔离与策略静态覆盖）；线上运行态受 `rolbypassrls` 限制见 §5 |
| `typecheck / lint / test / cloudbase:build / cloudbase:verify` 全绿 | §2 结果表 | 通过 |
| 契约类型与框架一致 | `pnpm run typecheck` 通过；V4 包络测试通过 | 通过 |

---

## 5. 安全与数据核验

1. **RLS 覆盖**：线上 `cbos` 共 51 张表，49 张启用 ENABLE + FORCE RLS 且具备 `tenant_isolation` 策略；`tenant`（平台租户目录）与 `schema_migrations`（系统表）不含 `tenant_id`，不启用 RLS。本次补齐 `cbos.upload_relations`（此前因迁移顺序未启用），由 `0059_upload_relations_rls.sql` 幂等修复。
2. **运行态 RLS 风险**：当前环境表 owner 与 `service_role` 的 `rolbypassrls=true`，RLS 策略不能阻止 owner 连接越权读取；跨租户隔离依赖云函数显式 `tenant_id` 过滤与入参隔离测试。后续应使用非 BYPASSRLS 角色访问业务表以启用 RLS 实际拦截（已在 `docs/development-plan-merchant-platform.md` §1.2 环境确认项中记录）。
3. **金额**：线上仅 4 个比率列使用 `numeric(5,4)`（`agent_product_scopes.commission_rate`、`agent_sales_records.commission_rate`、`member_level.discount_rate`、`member_level.point_rate`）；业务金额列均为 BIGINT 整数分。
4. **权限码**：`packages/contracts/permission.ts` 共 20 个权限码；模块契约中的 12 个业务权限码与全局权限码表一致；6 角色矩阵在 `permission-matrix.test.ts`、`tenant-routes.test.ts`、`tenant-auth.test.ts` 中断言。
5. **鉴权**：各业务函数会话守卫使用权限码常量（无字符串字面量）；管理端点未鉴权 401 已在线上冒烟（product、order、member、auth、options）验证；公开端点仅限流与固定租户。
6. **日志与敏感信息**：异常摘要以 info 级 stdout 输出以匹配 CLS 采集；响应不返回完整 openid、手机号密文、密钥或数据库错误文本（会员 DTO 脱敏测试覆盖）。

---

## 6. 遗留项与阻塞

| 项 | 状态 | 说明与后续 |
| --- | --- | --- |
| 1.7 库存基础与 `inventory` 函数 | 未实施 | 需先落地门店主数据（`store` 表）；`sku_store_stock` 粒度、移动加权成本与流水表依赖门店 ID |
| 1.9 `scene.resolve` 与 `marketing` 函数 | 未实施 | 依赖 `mini_program_codes` 注册表与门店/代理商/接龙/报价等业务实体校验，以及小程序 openid 登录态；现阶段仅完成订单七态与支付底座 |
| 1.9 `business.order.*` 与 `pay.*` 端点形态 | 未统一 | 现有端点为 `/order/orders/*`、`/payment/*` 管理面路由；顾客端与支付网关端点随阶段 2.1、2.2 补齐 |
| 1.5 `config` 命名与 `admin.config.*` | 按用户指令保留 | 当前继续使用 `cloudfunctions/options` 与 `/options/*` 路由，存储已切 PG 配置表 |
| 1.8 `business.member.*` 顾客端接口 | 未实施 | 依赖小程序 openid 登录态；等级、签到、权益卡、注销匿名化属阶段 3.3 |
| M1 人工交互复核 | 待用户确认 | Web 后台登录、分类/规格/商品建档、上下架与库存调整页面交互（按约定不截图，由用户手工确认） |

---

## 7. 结论与后续建议

1. 阶段 1 的自动化门禁（类型检查、Lint、338 项测试、云函数构建与 12 函数产物自检）全部通过；任务 1.1、1.2、1.3、1.4、1.6、1.8 通过，1.5 按用户指令保留 `/options`，1.7 未实施，1.9 完成订单与支付底座但 `scene.resolve` 未实施，1.10 完成自动化验收与本验收单。
2. M1 门禁中命令与契约门禁通过；3 项业务交互门禁待用户手工复核；「库存调整」目前为 SKU 单库存口径，按 4.3 目标的 SKU + 门店口径未达标。
3. 建议下一步先确认门店主数据（`store` 表与默认门店初始化）方案，再推进 1.7 库存基础与 1.9 `scene.resolve`；若优先进入阶段 2，可先做 2.1 订单管理补齐与 2.2 支付补齐（不依赖门店主数据）。

---

## 8. 参考

- 开发计划：[development-plan-merchant-platform.md](development-plan-merchant-platform.md)
- 门禁测试：`__tests__/stage1-acceptance.test.ts`
- 会员模块说明：[modules/member/README.md](../modules/member/README.md)
- 认证说明：[authentication.md](authentication.md)
