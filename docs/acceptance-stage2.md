# 阶段 2 验收单（M2 Web 业务闭环 + 商城 6.1）

| 元数据 | 值 |
| --- | --- |
| 状态 | 自动化门禁通过；部分任务按环境/凭据保持有条件通过或未完成（见 §3、§6） |
| 版本 | 1.0 |
| 日期 | 2026-12-26 |
| 适用范围 | `docs/development-plan-merchant-platform.md` §6 阶段 2（任务 2.1–2.10）与 §6.3 M2 门禁 |
| 验收对象 | 线上环境 `cloudbaseone-d1goqvyky371438e7` 与当前仓库代码（以代码实际实现为准） |
| 证据来源 | 2026-12-26 自动化命令输出、线上迁移与 SQL/API 冒烟记录（计划变更 0.23–0.67）、`__tests__/` 与 §2 验收用例 |

---

## 1. 验收范围与方法

1. **自动化门禁**：执行 `pnpm run typecheck`、`pnpm run lint`、`pnpm run test`、`pnpm run cloudbase:build`、`pnpm run cloudbase:verify`。
2. **门禁用例**：新增 `__tests__/stage2-acceptance.test.ts`（7 项），覆盖运费计算（固定/按地区/免运费门槛/非法输入）、MALL 短码 → 商城首页 → 分类 → 详情集成链路、商城公开字段白名单审计、顾客地址归属与 RLS 审计、各业务模块验收证据齐备、阶段验收单完整性。
3. **业务测试**：订单状态流转与退款审批（`order-refund-flow.test.ts`、`order-inventory-switch.test.ts`）、支付与对账（`payment.test.ts`、`payment-reconciliation.test.ts`）、库存与配方（`inventory-*.test.ts`）、物流回调（`logistics-callback.test.ts`）、文件（`files-*`、`service-file.test.ts`）、通知（`service-notify.test.ts`、`notify-wechat.test.ts`）、运维（`ops-*`、`logging.test.ts`、`auditor-daily-snapshot.test.ts`）、积分计费（`credit-*.test.ts`、`order-credit.test.ts`）、商城 6.1（`mall-*.test.ts`）与配置（`options*.test.ts`、`config-*.test.ts`）。
4. **线上核验**：各批次迁移应用与登记 `schema_migrations`；线上 SQL/API 冒烟（库存入库与扣减、支付回调幂等、物流回调验签与幂等、文件上传校验、订阅消息内部发送、运维快照与清理、积分预留提交回滚与对账、商城公开接口与配置页）。
5. **人工交互项**：按项目约定不做界面截图；Web 后台的订单发货/退款审核、积分计费页、运费与地址配置页、日志与快照页面等浏览器交互由用户手工复核。

---

## 2. 自动化命令结果

| 检查项 | 命令 | 结果 | 说明 |
| --- | --- | --- | --- |
| 类型检查 | `pnpm run typecheck` | 通过 | `tsc6 --noEmit` 无错误 |
| ESLint | `pnpm run lint` | 通过（0 error） | 14 项既有 warning（React Hook 依赖、Fast Refresh 提示），无新增错误 |
| 单元测试 | `pnpm run test` | 通过 | 81 文件 524 项全部通过（含本验收测试 7 项） |
| 云函数构建 | `pnpm run cloudbase:build` | 通过 | 16 个函数产物（15 个业务函数 + 平台 health） |
| 产物自检 | `pnpm run cloudbase:verify` | 通过 | 16 个函数，失败 0 项 |

新增验收用例逐项结果（`__tests__/stage2-acceptance.test.ts`）：

| # | 用例 | 结果 |
| --- | --- | --- |
| 1 | 固定运费与免运费门槛按整数分计算，门槛等于商品金额时免运费 | 通过 |
| 2 | 按地区运费仅匹配地区列表，未覆盖地区与空地区配置返回 null | 通过 |
| 3 | MALL 短码解析出目标租户后依次驱动商城首页、分类与详情（含统一空态） | 通过 |
| 4 | 商城公开字段白名单不返回编码与成本，公开路由不读取请求体租户 | 通过 |
| 5 | 顾客地址读写按 customer_id 强归属且表启用 RLS 与默认地址唯一 | 通过 |
| 6 | 订单退款、库存、支付、物流回调与积分计费验收证据齐备 | 通过 |
| 7 | 阶段 2 验收单存在并覆盖验收方法、任务明细、M2 门禁与遗留项 | 通过 |

---

## 3. 任务验收明细

| 任务 | 计划产出核对 | 验收证据 | 结论 |
| --- | --- | --- | --- |
| 2.1 订单管理补齐 | 订单七态与退款审批（申请人/审批人分离、5→2/3/4 回退）、发货幂等、导出审计 | `__tests__/order-refund-flow.test.ts`（8 项含退款申请推进、拒绝回退、发货幂等、导出脱敏审计）、`order-inventory-switch.test.ts`；线上 0060/0066 迁移登记；路由保持 `/order/orders/*` 形态 | 通过（浏览器交互待人工复核） |
| 2.2 支付补齐 | 微信 APIv3 支付/退款、累退校验、`(out_trade_no, refund_no)` 幂等、对账差异标记、支付回调事件幂等 | `__tests__/payment.test.ts`、`payment-reconciliation.test.ts`（6 项）；`callback_event` 唯一索引；支付宝渠道按资质阻塞直接拒绝（单测覆盖） | 部分通过（微信通道通过；支付宝未接入，资质阻塞） |
| 2.3 库存补齐 | 库存域 `inventory` 函数、入库单与移动加权成本、盘点、预警、配方与预估可售、旧 SKU 单库存下线 | `cloudfunctions/inventory/` 12 端点、`__tests__/inventory-function.test.ts`、`inventory-domain.test.ts`、`product-stock-retire.test.ts`；线上 0081 迁移退役旧 product_stock_*；批次 0.51 冒烟库存汇总口径 | 通过（库存流转与配方接口通过，页面交互待人工复核） |
| 2.4 物流 | 物流账号/运单/打印记录基础、回调验签 + 5 分钟防重放 + 幂等 + 租户反查、轨迹状态机 | `0022/0023` 物流域、`0036/0086` 回调事件与 `logistics_callback_apply`；`__tests__/logistics-callback.test.ts`（7 项）与 `logistics-function.test.ts`（3 项）；线上单测签名/过期/幂等冒烟通过 | 部分通过（回调安全闭环通过；微信物流助手/即时配送真实 Provider 接口与面单、预下单端点未实施，阻塞：小程序物流凭据与订单地址数据） |
| 2.5 文件上传 | `service` 承载文件 7 端点、上传凭证与 Magic Bytes、短期签名链接、用量与引用拦截、`file_relation` 自动同步、旧媒体退役 | `modules/file/`、`cloudfunctions/service/routes/file.ts`、`0034/0036/0040` 等迁移；`__tests__/service-file.test.ts`（7 项）、`files-domain.test.ts`、`files-relation-sync.test.ts`、`file-orphan-check.test.ts`、`file-module.test.ts`、`upload rate guard` 429 用例 | 通过（线上 cms 桶创建后上传验证通过） |
| 2.6 通知 | 模板与记录管理、重试、派发器、内部发送端点、微信订阅消息发送器 | `cloudfunctions/service/lib/{dispatch.ts,wechat-subscribe.ts}`、`0035/0085`；`service-notify.test.ts`、`notify-wechat.test.ts`（9 项）、`notify-module.test.ts`；线上内部发送幂等与未配置通道 FAILED 冒烟通过 | 部分通过（通道与幂等逻辑通过；真实订阅消息需配置 `WECHAT_MINI_APP_ID/SECRET`） |
| 2.7 运维与配置 | `data_snapshot/operation_log/log_export_audit` PG 化、快照创建/列表/详情/删除与加密上传、日志查询/详情/导出审计、自动写入中间件、配置历史/回滚/导入导出/SSRF 连接测试、保留期配置、清理与每日快照幂等 | `0030-0035` 与 `0079-0086`；`ops-snapshot.test.ts`、`ops-cleanup.test.ts`、`system-ops-logs.test.ts`、`logging.test.ts`、`options.test.ts`、`config-*.test.ts`、`options-test-connection.test.ts`、`auditor-daily-snapshot.test.ts`；线上快照导出 59KB 加密对象、清理与每日跳过冒烟通过 | 部分通过（快照恢复 P1 未实施；`cloudfunctions/config` 未更名，按用户指令保留 `/options` 路由与 `system` 运维端点） |
| 2.8 积分计费 | `credit_*` 8 表、预留/提交/回滚、不足策略、扣减优先级、对账、加量包目录与发放、管理端与前端页面、订单创建扣减接入 | `0037/0038/0041` 与 `0087/0088/0092`；`credit-domain/function/module/pack-reconcile` 测试、`order-credit.test.ts`（10 项）；线上 `pack_5000` 发放、对账差异检出、`order_created` 编排单测通过 | 部分通过（核心账本、接口与订单扣减通过；加量包购买支付回调联动、导出/图片等其余扣减接入未实施；订单页面级联调待人工复核） |
| 2.9 商城 6.1 | MALL 场景码注册与解析、`mall_visible/mall_channel`、`customer_address`、`mall_freight_template`、`quota_counter`、公开商城首页/分类/详情白名单与统一空态、运费与地址配置页 | `0039/0040` 与 `0089/0090`；`mall-domain.test.ts`、`mall-routes.test.ts`、`mall-admin.test.ts`；`modules/mall/pages/freight` 页面与 `0014` 菜单；线上公开接口可见性过滤与空态冒烟、配置页静态托管 200 | 部分通过（Web 配置页、公开接口与小程序主包商城 3 页已交付；`miniprogram/packages/mall` 分包页面待周期三补齐） |
| 2.10 测试与验收 | 集成测试、库存/配额/运费单测、公开白名单与地址归属安全审计、阶段验收单 | 本验收单与 `__tests__/stage2-acceptance.test.ts`（7 项）；`__tests__/` 共 81 文件 524 项通过 | 通过（自动化）；遗留见 §6 |

---

## 4. M2 门禁核对（§6.3）

| 门禁项 | 证据 | 结论 |
| --- | --- | --- |
| Web 后台可完成订单发货与退款审核 | `order-refund-flow.test.ts` 退款申请/审批回退/发货幂等/导出审计通过；`/order/orders/ship`、refund 相关路由与权限守卫（order:update）静态校验通过 | 接口与测试通过；浏览器交互待用户手工复核 |
| 订阅/积分计费可下单并查询 | `credit` 云函数 11 条路由、控制台页面、`order-credit.test.ts` 下单扣减编排；线上 grant/reserve/commit/release/balance/reconcile 冒烟通过 | 通过（逻辑与接口层）；带会话的完整下单页面链路待人工复核 |
| 商城可浏览，地址与运费模板可配置 | 线上 `/product/public/mall/home`、`category`、`detail` 可见性过滤与空态冒烟通过；`/scene/public/code/resolve` MALL 短码解析通过；运费模板与地址管理端点、`modules/mall` 配置页与菜单落地；`miniprogram/pages/mall/{home,detail,checkout}` 已交付 | 部分通过：Web/公开接口侧与小程序商城 3 页已交付；分包页面待周期三补齐 |
| 全部公开接口字段白名单生效 | `stage2-acceptance.test.ts` 用例 4；`mall-domain.test.ts` 静态断言不返回编码与成本；`public-apis.test.ts` 公开端点白名单与越权断言 | 通过 |
| 物流回调安全约束生效（验签 + 5 分钟防重放 + 幂等 + 租户反查） | `logistics-callback.test.ts` 7 项；线上回调无参数/错签名/过期时间戳 401、重复事件幂等、未命中归属忽略并清理均通过 | 通过 |
| 退款审批申请人与审批人分离、退款累计不超实付 | `order-refund-flow.test.ts` 审批与回退断言；`payment.test.ts` 累退校验与 `(out_trade_no, refund_no)` 幂等；`payment-reconciliation.test.ts` 对账状态机 | 通过 |
| 测试与构建门禁全绿 | §2 结果表（typecheck、lint 0 error、81 文件 524 项、构建 16 函数、verify 通过） | 通过 |

---

## 5. 安全与数据核验

1. **权限矩阵**：`packages/contracts/permission.ts` 共 30 个权限码（新增 `snapshot:manage`、`credit:read`、`credit:manage` 等）；模块契约权限码均登记在全局表；`cashier/finance/support` 边界由 `permission-matrix.test.ts`、`tenant-auth.test.ts`、`tenant-routes.test.ts` 断言。
2. **RLS 覆盖**：新增业务表（`logistics_callback_event`、`credit_*` 六张租户表、`scene_code`、`quota_counter`、`customer_address`、`mall_freight_template` 等）均随 schema 启用 ENABLE + FORCE RLS 与 `tenant_isolation` 策略；`stage1-acceptance.test.ts` 静态校验持续通过。
3. **公开接口白名单**：`mall_home/mall_category/mall_detail` 不返回 SPU/SKU 编码与成本；`product_public_*` 保留既定公开白名单且不返回成本字段；`public-apis.test.ts`、`mall-domain.test.ts` 与 `stage2-acceptance.test.ts` 用例 4 校验。
4. **地址隐私（PIPL）**：`customer_address` 列表/更新/删除均带 `tenant_id` 与 `customer_id` 归属条件；默认地址部分唯一索引防止多默认；手机号格式校验；管理端地址接口由 `member:read/member:update` 权限保护；注销清除逻辑随会员注销任务列入阶段 3.3。
5. **凭证与密钥**：`WECHAT_LOGISTICS_CALLBACK_TOKEN`、`OPS_SNAPSHOT_KEY`、`SYSTEM_OPS_KEY`、`CREDIT_INTERNAL_KEY`、`SERVICE_INTERNAL_KEY`、`OPTIONS_*` 等仅存服务端环境变量；日志不打印密钥；前端不含密钥。
6. **回调与幂等**：物流回调 5 分钟时间偏差限制与事件幂等表；支付回调事件表唯一索引；积分发放/预留/提交/回滚幂等键；商城配额 `mall_sku/mall_order_monthly` 上限拒绝；每日快照当日跳过。
7. **日志与可观测**：操作/错误/安全日志自动写入 PG `operation_log`（自动掩码），导出写 `log_export_audit`，对账差异输出 info 级告警以匹配 CLS 采集。

---

## 6. 遗留项与阻塞

| 项 | 状态 | 说明与后续 |
| --- | --- | --- |
| 2.4 微信物流 Provider 真实接口 | 暂记录（外部依赖） | 物流助手/即时配送的轨迹查询、取消、面单、余额、预下单等需小程序物流凭据与订单地址/waybill_token 等前置数据；现有回调安全闭环与账号/运单/打印记录已完成 |
| 2.6 真实订阅消息发送 | 暂记录（外部凭据） | `wechat-subscribe` 发送器与模板/记录链路已完成；配置 `WECHAT_MINI_APP_ID` 与 `WECHAT_MINI_APP_SECRET` 即可启用，未配置时记录标 FAILED「订阅消息通道未配置」 |
| 2.7 快照恢复（P1） | 已实施 | `POST /system/snapshots/:id/restore` 支持 `OPS_RESTORE_TOKEN` 与 `confirmation: "RESTORE"` 双重确认，下载解密后按导出白名单与快照行 `id` 导入，跳过值为 `"***"` 的掩码字段并写 `cbos.snapshot_restore` 审计 |
| 2.7 `cloudfunctions/config` 收敛 | 按用户指令保留 | 继续使用 `cloudfunctions/options` 与 `/options/*`，运维在 `system`，定时清理在 `auditor`；未更名 `config` |
| 2.8 加量包购买支付回调联动 | 暂记录（真实支付回调） | `credit_pack_order` 与支付回调联动未做；当前通过内部 `credit/internal/pack` 按目录发放并幂等 |
| 2.8 其余业务扣减接入 | 核心导出已接入 | 订单创建、日志导出与订单导出已接入积分预留/提交/回滚（复用 `runWithExportCredit`）；价格目录 `image_generate` 已配置但当前无对应云端业务端点 |
| 2.9 小程序商城页面与入口 | 已实施 | `miniprogram/` 已补商城首页、商品详情与结算页，对接 `/scene/public/code/resolve`、`/product/public/mall/*` 与 `/order/public/mall/*`，端侧不保存内部密钥 |
| 每日快照外部调度 | 暂记录（外部调度） | `auditor` 已可按配置触发每日快照（当日幂等跳过）；需由外部定时（`pg_cron + tencentdb_scf` 或云托管调度）定期调用 `auditor` |
| 运行态 RLS 角色风险 | 暂记录（环境侧决策） | 当前 `service_role` 具 `rolbypassrls`，跨租户隔离依赖云函数显式 `tenant_id` 过滤；需改用非 BYPASSRLS 角色才能让策略实际拦截越权 |
| Web 页面人工交互复核 | 暂记录（人工复核） | 订单发货/退款审核、积分计费页、运费与地址配置页、日志审计与数据快照页面、商城订单凭证打印、优惠券/积分明细、官网表单与客服控制台（按约定不截图，由用户在浏览器自查） |

---

## 7. 结论与后续建议

1. 阶段 2 自动化门禁全部通过：类型检查、Lint 0 error（14 项既有 warning）、81 文件 524 项单元测试、16 个函数构建与产物自检。
2. M2 门禁中「公开接口白名单」「物流回调安全约束」「退款审批分权与累退校验」「订阅/积分计费查询与扣减逻辑」通过；「Web 订单发货与退款审核」接口与测试通过待人工交互复核；「商城可浏览 + 地址与运费模板可配置」Web、公开接口与小程序商城 3 页已交付（以 §6 `:101` 为准），分包页面待周期三。
3. 建议进入阶段 3 前先补齐两项收口：微信物流 Provider 真实接口（凭据就绪后）与加量包支付联动；同时按阶段 3 任务推进商城 6.2（购物车/结算/订单/售后）与小程序工程。

---

## 8. 参考

- 开发计划：[development-plan-merchant-platform.md](development-plan-merchant-platform.md)
- 阶段 1 验收单：[acceptance-stage1.md](acceptance-stage1.md)
- 门禁测试：`__tests__/stage2-acceptance.test.ts`
- 批次变更记录：`development-plan-merchant-platform.md` 变更记录 0.23–0.67

---

## 9. 小程序阶段验收单（G2，周期二）

依据 `docs/miniprogram-development-plan.md` v1.11 §7.2 逐项核对；自动化用例逐项列出通过/失败，环境与真机项单列待复核，不以汇总统计替代逐项结论。

### 9.1 自动化用例（逐项）

| 用例 | 结果 |
| --- | --- |
| `__tests__/miniprogram-phase2.test.ts`：0085/0136 逐字一致与 FORCE RLS / 函数授权 | 通过 |
| `__tests__/miniprogram-phase2.test.ts`：工程配置移除 `style: "v2"`、禁索引、锁版 TDesign 1.9.5、隐私与分包声明 | 通过 |
| `__tests__/miniprogram-phase2.test.ts`：端侧零密钥、不硬编码网关、打印不含明文手机号 | 通过 |
| `__tests__/miniprogram-phase2.test.ts`：jscode2session 成功返回 openid 与 unionid | 通过 |
| `__tests__/miniprogram-phase2.test.ts`：微信 errcode / 空 openid 抛明确错误 | 通过 |
| `__tests__/miniprogram-phase2.test.ts`：带 `wxLoginCode` 签发 `sceneToken` 与 `customerId` | 通过 |
| `__tests__/miniprogram-phase2.test.ts`：微信凭据缺失返回 503 | 通过 |
| `__tests__/miniprogram-phase2.test.ts`：匿名预拉取返回 8 模块零值/空数组 | 通过 |
| `__tests__/miniprogram-phase2.test.ts`：无效 `sceneToken` 401 与模块数越界 400 | 通过 |
| `__tests__/miniprogram-phase2.test.ts`：有效 `sceneToken` 缓存复用与回传令牌 | 通过 |
| `__tests__/miniprogram-phase2.test.ts`：AST 白名单编译、剥离 HTML 与丢弃非云存储外链 | 通过 |
| `__tests__/miniprogram-phase2.test.ts`：售后模板/静态页 AST 与 404/400 | 通过 |
| `__tests__/miniprogram-runtime.test.ts`：金额分转元、脱敏、状态文案与日志控制字符清洗 | 通过 |
| `__tests__/miniprogram-runtime.test.ts`：网关白名单校验、V4 解包与错误码透传 | 通过 |
| `__tests__/miniprogram-runtime.test.ts`：断网快速失败、读请求退避重试、非幂等写不重试 | 通过 |
| `__tests__/miniprogram-runtime.test.ts`：并发 401 单飞刷新并回放队列 | 通过 |
| `__tests__/miniprogram-runtime.test.ts`：同 `requestId` 在途请求取消 | 通过 |
| `__tests__/miniprogram-runtime.test.ts`：仅缓存白名单静态模块，商品域实时请求 | 通过 |
| `__tests__/miniprogram-runtime.test.ts`：过期项 SWR 先返旧值并后台刷新、按命名空间失效 | 通过 |
| `__tests__/miniprogram-runtime.test.ts`：Storage 配额超限降级为仅内存且不调用 `clearStorageSync` | 通过 |
| `__tests__/miniprogram-runtime.test.ts`：弱网与离线只读不发起预取 | 通过 |
| `__tests__/miniprogram-runtime.test.ts`：768/992/1200/1920 断点判定与 16px 滞回 | 通过 |
| `__tests__/miniprogram-runtime.test.ts`：隐私未同意不放行、同意按钮触发授权回调 | 通过 |
| `__tests__/miniprogram-runtime.test.ts`：切换场景码清空购物车/顾客编号并清理令牌 | 通过 |
| `__tests__/terminal-miniprogram.test.ts`：终端会话鉴权打印/离线端点契约 | 通过 |
| `__tests__/terminal-miniprogram.test.ts`：离线补录 `client_event_id` 幂等与会话守卫 | 通过 |
| `__tests__/terminal-miniprogram.test.ts`：终端工程配置与打印/离线页面齐备 | 通过 |
| `__tests__/terminal-miniprogram.test.ts`：端侧不硬编码任何内部密钥 | 通过 |
| `__tests__/terminal-miniprogram.test.ts`：商城页面经 `services/` 分层接入且无内部密钥 | 通过 |
| `__tests__/terminal-miniprogram.test.ts`：外卖日终对账模板与运维 Runbook 齐备 | 通过 |

### 9.2 构建与静态门禁（逐项）

| 门禁命令 | 结果 |
| --- | --- |
| `pnpm run typecheck` | 通过 |
| `pnpm run lint`（0 error，14 项既有 warning） | 通过 |
| `pnpm exec eslint -c miniprogram/eslint.config.mjs miniprogram` | 通过 |
| `pnpm run test`（106 文件 671 项） | 通过 |
| `pnpm run build` | 通过 |
| `pnpm run cloudbase:build`（20 函数） | 通过 |
| `pnpm run cloudbase:verify`（20 函数，失败 0 项） | 通过 |
| `pnpm run mp:check`（`miniprogram-ci packNpmManually` 与构建期配置就绪） | 通过 |

### 9.3 待环境与手工复核（未判定通过）

| 项 | 状态 | 阻塞原因 / 复核方式 |
| --- | --- | --- |
| 真实 AppID 与 `urlCheck: true` 合法域名 | 通过 | `project.config.json` 已设为真实 AppID；微信公众平台已配置 `request` 合法域名 `https://cloudbaseone-d1goqvyky371438e7.service.tcloudbase.com`；`config.js` 构建期注入同域名 |
| `WECHAT_MINI_APP_ID` / `WECHAT_MINI_APP_SECRET` | 通过 | 已写入本地 `.env`（不入库）并注入 `scene` 函数产物；线上 `/scene/public/code/resolve` 无效码返回 401 `WECHAT_LOGIN_INVALID` |
| 线上执行 `migrations/0136` 并登记迁移历史 | 通过 | 经 `managePgDatabase.applyMigration` 以版本 `20261227160000` 应用成功并落库校验 |
| 分批部署 `scene`、`content` 云函数（`pnpm run cloudbase:deploy`） | 通过 | 两函数均部署成功，路由保持且统一在 `Domain="*"` |
| `MP_APPID` / `MP_PRIVATE_KEY_PATH` 与 `pnpm mp:preview` / `mp:upload` 体积门禁 | 待复核 | 上传密钥与 IP 白名单由你在 CI 配置，禁止入仓 |
| 基础库 2.12.0～3.5.0 真机渲染、隐私弹窗同意/拒绝/低版本三态、断点切换、预缓存命中率与打印脱敏真机验证 | 待复核 | 按项目约定由你手工复核，不做截图 |

**G2 结论**：自动化、构建门禁、线上迁移与 `scene`/`content` 部署全部通过；合法域名与真机效果由用户手工复核，可进入 G3。
