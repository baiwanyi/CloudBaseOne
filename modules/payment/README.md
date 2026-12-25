# 支付退款模块（payment）

| 元数据 | 值 |
| --- | --- |
| 状态 | 已实施（微信支付 APIv3 服务端链路；支付宝通道与日终对账任务待扩展） |
| 版本 | 1.0.0 |
| 日期 | 2026-12-25 |
| 适用范围 | `modules/payment/`、`cloudfunctions/payment/`、`modules/payment/database/` |
| 模块名 | `payment` |
| 权限码 | `payment:read`、`payment:update`（定义于 `payment.contracts.ts`） |
| 代码基准 | 以当前代码实际实现为准；文档与代码冲突时以代码为准并同步修订文档 |

> 目录归属约束见 [`docs/guide-custom-module.md`](../../docs/guide-custom-module.md) §3.1、§4.8；支付凭证只在云函数环境变量中注入，前端不持有任何密钥。

---

## 1. 模块定位与边界

### 1.1 职责

服务端统一支付抽象：统一下单（金额服务端重算）、支付状态查询、支付/退款回调验签解密与三层幂等落账、退款申请与双人分离审批、超时关单、对账差异记录与租户支付接入配置（仅掩码）。支付子状态与订单状态分维度记录。

### 1.2 用户与场景

| 角色 | 场景 |
| --- | --- |
| 具备 `payment:read` 的会话 | 查看支付单、退款单、对账差异与支付接入掩码配置 |
| 具备 `payment:update` 的会话 | 统一下单、网关查询、提交退款申请、审批退款、超时关单、配置变更 |
| 微信支付网关 | 异步回调 `/payment/callbacks/pay`、`/payment/callbacks/refund`（独立验签，不走会话） |

### 1.3 非目标与当前未实施项

| 项 | 状态 |
| --- | --- |
| 支付宝通道与第三方应用授权代调用 | 未实施（契约预留 `ALIPAY` 枚举） |
| 日终拉取网关账单自动对账与差异闭环 | 未实施（当前记录金额差异并提供查询） |
| 服务商进件与结算账户变更直连微信接口 | 未实施（当前仅维护掩码配置与状态） |
| 平台分账、抽成与资金归集 | 明确不做 |

### 1.4 依赖模块

无编译期业务模块依赖；运行期通过 `order_get`、`order_transition` 与 `order` 模块编排订单状态和库存/佣金联动。

---

## 2. 用户故事

1. 运营人员填写订单 ID 发起统一下单，服务端重算金额并生成微信支付参数，前端不传金额。
2. 顾客完成支付后，微信回调经四头验签、AES-256-GCM 解密与幂等落账，订单自动推进到待发货。
3. 客服提交退款申请，另一名财务/店主审批后由服务端调用微信退款接口，累计金额与月度次数受服务端限制。
4. 全额退款回调后支付单与订单进入已退款，库存回补、佣金作废。
5. 财务查看对账差异与租户支付接入掩码配置。

---

## 3. 功能清单与优先级

| 功能 | 落点 | 优先级 | 验收标准 |
| --- | --- | --- | --- |
| 支付记录与筛选 | `/payment/payments` | P0 | 按状态、渠道、关键词筛选；金额以整数分展示 |
| 统一下单 | `UnifiedOrderDialog.tsx` → `POST /payments/unified-order` | P0 | 仅接受 `orderId`/`channel`（`.strict()`），金额服务端重算 |
| 网关支付查询 | `POST /payments/query` | P0 | 经签名 GET 查询微信网关状态并附带本地支付单 |
| 支付回调 | `POST /callbacks/pay` | P0 | 四头验签 + 5 分钟防重放 + 三层幂等 + 金额差 ≤1 分 |
| 退款申请与审批 | `/payment/refunds` | P0 | 申请人与审批人不得同账号；累计 ≤ 实付；月度上限 10 次 |
| 退款回调 | `POST /callbacks/refund` | P0 | 幂等落账，全额退款推进订单终态 |
| 超时关单 | `POST /internal/timeout-close` | P0 | 30 分钟未支付自动关闭并回补库存 |
| 对账差异与配置 | `/payment/reconciliation` | P1 | 展示差异明细与接入方式/银行卡后四位掩码 |
| 日终自动对账任务 | — | P1 | 未实施 |

---

## 4. 关键业务规则与状态机

### 4.1 支付子状态（与订单状态分层）

`PENDING` 待支付 → `PAYING` 支付中 → `PAID` 已支付 → `REFUNDED` 已退款；分支：`CLOSED` 已关闭、`MANUAL_REVIEW` 人工审核（回调金额差异 >1 分）。

### 4.2 三层幂等与金额重算

1. `payment(out_trade_no)`、`payment(transaction_id)`、`refund(refund_no)`、`callback_event(provider,event_id,out_trade_no)` 唯一索引为权威。
2. `payment_callback_apply` / `payment_refund_callback_apply` 先占位 `callback_event`，重复事件直接幂等成功。
3. 支付子状态 CAS（`PENDING/PAYING → PAID`），再经 `order_transition(id, 2)` 推进订单；任一步失败返回 `ok:false`，回调响应 `500 FAIL` 让支付方重试。
4. 回调金额与 `payment.amount_cents` 差值超过 1 分：写 `reconciliation_log(diff_type='AMOUNT_MISMATCH')`，支付单置 `MANUAL_REVIEW`，不自动入账。

### 4.3 退款审批与逆向幂等

- `payment_refund_apply` 校验支付单为 `PAID`、累计退款 ≤ 实付、当月退款次数 < 10（服务端常数，不由前端传入）。
- `payment_refund_audit` 校验 `apply_by <> audit_by`；批准后置 `AUDITED` 并由云函数调用微信退款 API。
- 退款回调按 `(out_refund_no, event_id)` 幂等；全额退款置 `payment.status='REFUNDED'` 并调用 `order_transition(id, 6, '全额退款成功')`，部分退款仅更新退款单。

### 4.4 微信支付 APIv3 安全原语（`lib/wechat-pay.ts`）

- 仅使用 Node 内置 `crypto`/`https`：APIv3 `WECHATPAY2-SHA256-RSA2048` 请求签名、小程序 `wx.requestPayment` 参数签名、回调四头验签（时间戳偏差 ≤300 秒）、AES-256-GCM 解密 `resource.ciphertext`。
- 请求目标主机白名单 `api.mch.weixin.qq.com` 防 SSRF，超时 10 秒；回调摘要以 SHA-256 留痕，敏感头不输出日志。

---

## 5. 数据模型

| 表 | 职责 |
| --- | --- |
| `payment` | 支付单：订单号、渠道、接入方式、商户单号、交易号、金额（分）、子状态、回调摘要 |
| `callback_event` | 回调事件幂等与原始摘要 |
| `refund` | 退款单：金额（分）、原因、状态、申请人与审批人 |
| `reconciliation_log` | 对账差异（网关金额、本地金额、差异类型与状态） |
| `tenant_payment_config` | 租户接入方式、商户号掩码、银行卡后四位、结算状态（不含完整卡号与密钥） |

DDL：`database/schema/0001_payment_domain.sql`；RPC：`0002_payment_rpc.sql`；增量迁移：`database/migrations/0030`、`0031`；权限与菜单种子：`database/seeds/0001_permissions.sql`、`0002_payment_menu_seed.sql`。

---

## 6. 端点契约

云函数 `cloudfunctions/payment/`（HTTP 路径 `/payment`），全部 `POST`，常量见 `payment.contracts.ts` 的 `PaymentEndpoint`。

| 端点（相对 `/payment`） | 守卫 | 权限 |
| --- | --- | --- |
| `/payments/list`、`/payments/get`、`/payments/query`、`/refunds/list`、`/reconciliation/list`、`/config/get` | 会话守卫 | `payment:read` |
| `/payments/unified-order`、`/refunds/apply`、`/refunds/audit`、`/config/update`、`/internal/timeout-close` | 会话守卫 | `payment:update` |
| `/callbacks/pay`、`/callbacks/refund` | 独立验签守卫 | 四头验签，不走会话 |

回调应答 `{ code: 'SUCCESS' | 'FAIL', message }`，成功 200，失败 500 触发支付方重试。

---

### 6.1 对外公开只读端点（小程序等外部程序）

**调用方法**

- 请求地址：`POST https://<CLOUDBASE_ENV_ID>.service.tcloudbase.com/payment/public/...`；同源前端可用相对路径 `/payment/public/...`。`<CLOUDBASE_ENV_ID>` 取当前云开发环境 ID。
- 请求头：`Content-Type: application/json`；无需会话 Cookie、`x-csrf-token`、API Key 或签名。
- 请求体：JSON 对象（无参数端点传 `{}`）；租户由服务端按固定单租户回填，忽略客户端传入的 `tenantId`。
- 限流：按客户端 IP 60 次/分钟，超限返回 `429 RATE_LIMITED`。
- 响应包络：V4 四字段 JSON；成功 `{ "requestId": "...", "result": ... }`，失败 `{ "requestId": "...", "code": "...", "message": "..." }`。
- 公开面仅只读，状态过滤与字段白名单由 `payment_public_` 系列 RPC 在数据库层强制；管理面写操作须经会话权限守卫，不在公开面暴露。

**错误码**

| HTTP | code | 说明 |
| --- | --- | --- |
| 400 | `PARAMS_INVALID` | 请求体非 JSON 对象或字段不合法，首个非法字段见 `message` |
| 404 | `NOT_FOUND` | 资源不存在或已下架（仅详情/状态类端点） |
| 429 | `RATE_LIMITED` | 超过 60 次/分钟 IP 限流 |
| 500 | `INTERNAL_ERROR` | 服务端异常，仅返回固定文案，不回显数据库错误 |

**端点与参数**

#### `POST /payment/public/status`

- 请求参数：

| 字段 | 类型 | 必填 | 约束 | 说明 |
| --- | --- | --- | --- | --- |
| `outTradeNo` | string | 是 | 1–64 字符 | 商户单号 |

- 返回 `result.item`（`PublicPaymentStatus`）；不存在返回 `404 NOT_FOUND`。不含微信交易号、回调摘要、订单内部 ID 与商户配置：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `outTradeNo` | string | 商户单号 |
| `status` | `'PENDING' \| 'PAYING' \| 'PAID' \| 'CLOSED' \| 'REFUNDED' \| 'MANUAL_REVIEW'` | 支付子状态 |
| `amountCents` | number | 支付金额，整数分 |
| `paidAt` | string \| null | 支付时间，UTC ISO 字符串；未支付为 `null` |
| `createdAt` | string | 创建时间，UTC ISO 字符串 |

请求示例：

```json
{ "outTradeNo": "PAY202612250001" }
```

返回示例：

```json
{ "requestId": "req-1", "result": { "item": { "outTradeNo": "PAY202612250001", "status": "PAID", "amountCents": 990, "paidAt": "2026-12-25T00:01:00Z", "createdAt": "2026-12-25T00:00:00Z" } } }
```

## 7. 关键时序

```text
POST /payment/payments/unified-order（仅 orderId/channel）
  → payment_unified_order（order_get 重算金额 + 生成 out_trade_no）
  → 微信 /v3/pay/transactions/jsapi 签名下单 → 返回小程序支付参数
微信异步回调 → /payment/callbacks/pay（验签 + 解密）
  → payment_callback_apply（事件去重 + 金额重算 + 状态 CAS）
  → order_transition(id, 2) → 待发货
退款审批通过 → /payment/refunds/audit → 微信 /v3/refund/domestic/refunds
退款回调 → payment_refund_callback_apply → 全额时 order_transition(id, 6)
```

---

## 8. 权限、租户与安全设计说明

- **【安全设计说明】**
  - **机制**：防止回调重放、金额篡改、重复入账、自审自批退款、密钥泄露与结算卡号冒用。
  - **实现**：四头验签 + 5 分钟防重放 + PG 唯一索引与状态 CAS + 服务端金额重算 + 审批人不同账号 + 凭证仅云端环境变量 + 银行卡仅存后四位 + 配置变更 `isConfirmed` 二次确认。
  - **配置阈值**：回调时间戳偏差 ≤300 秒、微信请求超时 10 秒、金额容差 1 分、月度退款上限 10 次、未支付 30 分钟关单。
  - **合规**：支付记录含交易标识，日志脱敏；无完整卡号、APIv3 密钥或私钥入库、进前端或日志；T+1 结算路径与开户实名流程未确认前不启用自动结算。

---

## 9. 异常、边界与降级

| 场景 | 处理 |
| --- | --- |
| 回调验签失败或超时 | 401 `SIGNATURE_INVALID`，不推进订单 |
| 重复回调 | 幂等成功 200 |
| 回调金额差 >1 分 | 记录对账差异，支付单置 `MANUAL_REVIEW`，不自动入账 |
| 累计退款超实付 / 月度超频 | 400 `VALIDATION` |
| 同一账号申请并审批 | 403 `FORBIDDEN` |
| 凭证未就绪 | 资金路径明确失败，不修改订单状态；回调返回 503/FAIL |
| 网关不可用 | 明确失败，订单仍待付款 |

---

## 10. 成功指标

- 重复入账 = 0、重复出款 = 0、回调 P95 ≤ 2 秒（快速应答）、对账差异当日闭环。
- `pnpm run lint` / `typecheck` / `test` / `build` / `cloudbase:build` / `cloudbase:verify` 通过。

---

## 11. 开放问题

- 微信支付服务商资质与平台小程序 AppID 绑定、租户特约商户进件与 0.01 元打款校验；支付宝通道是否启用；日终对账任务调度与差异人工闭环；证书到期告警。

---
