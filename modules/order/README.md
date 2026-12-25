# 订单履约模块（order）

| 元数据 | 值 |
| --- | --- |
| 状态 | 已实施（订单状态机、库存与佣金联动；物流配送模板待扩展） |
| 版本 | 1.0.0 |
| 日期 | 2026-12-25 |
| 适用范围 | `modules/order/`、`cloudfunctions/order/`、`modules/order/database/` |
| 模块名 | `order` |
| 权限码 | `order:read`、`order:update`（定义于 `order.contracts.ts`） |
| 代码基准 | 以当前代码实际实现为准；文档与代码冲突时以代码为准并同步修订文档 |

> 目录归属约束见 [`docs/guide-custom-module.md`](../../docs/guide-custom-module.md) §3.1、§4.8。

---

## 1. 模块定位与边界

### 1.1 职责

管理订单主链路：创建订单（金额重算、场景价、代理商范围校验与库存扣减）、分页查询与详情、按状态机推进履约状态，并在取消/退款时联动库存回滚、佣金作废与场景销量回退。

### 1.2 用户与场景

| 角色 | 场景 |
| --- | --- |
| 具备 `order:read` 的会话 | 按状态、关键词、代理商、场景筛选订单，查看明细与佣金记录 |
| 具备 `order:update` 的会话 | 新建订单、确认支付、发货、完成、发起退款、确认退款、取消订单 |

### 1.3 非目标与当前未实施项

- 物流配送模板与运费计算、快递/即时配送对接、售后申请单：未实施。
- 微信支付网关调用与验签由 `payment` 模块承担；本模块仅维护订单状态机与业务联动。

### 1.4 依赖模块

编译期依赖 `product`（经 `product_sku_resolve_for_order`、`product_stock_deduct`、`product_stock_rollback`），运行期消费 `scene`（场景价与销量）与 `agent`（商品范围与佣金记录）；`payment` 回调经 `order_transition` 推进订单状态。

---

## 2. 用户故事

1. 运营人员录入 SKU ID 与收货信息创建订单，服务端按 SKU/场景价重算金额并原子扣减库存。
2. 审核人员按状态机打单、发货、完成订单；不可跨越状态直接跳转。
3. 客服人员发起退款或确认退款，库存按订单号幂等回补、佣金自动作废。
4. 顾客超时未支付时定时关单，库存同步释放。

---

## 3. 功能清单与优先级

| 功能 | 落点 | 优先级 | 验收标准 |
| --- | --- | --- | --- |
| 订单列表与筛选 | `/order/orders` | P0 | 状态、关键词、代理商 ID、场景 ID 筛选与分页 |
| 订单创建 | `OrderCreateDialog.tsx` → `POST /orders/create` | P0 | 仅传 SKU 与数量，金额服务端重算；`orderNo` 幂等且库存原子扣减 |
| 订单详情 | `OrderDetailDialog.tsx` | P0 | 展示明细行与代理商佣金记录 |
| 状态机流转 | `OrdersTable.tsx` → `POST /orders/transition` | P0 | 仅允许白名单转换；异常返回 400 `VALIDATION` |
| 配送模板 | — | P1 | 未实施 |

---

## 4. 关键业务规则与状态机

### 4.1 订单状态（1–7）

| 值 | 含义 | 值 | 含义 |
| --- | --- | --- | --- |
| 1 | 待付款 | 5 | 退款中 |
| 2 | 待发货 | 6 | 已退款 |
| 3 | 已发货 | 7 | 已取消 |
| 4 | 已完成 | | |

### 4.2 允许转换白名单（`order_transition`）

| 当前状态 | 允许目标 |
| --- | --- |
| 1 待付款 | 2 待发货、7 已取消 |
| 2 待发货 | 3 已发货、5 退款中、6 已退款 |
| 3 已发货 | 4 已完成、5 退款中、6 已退款 |
| 4 已完成 | 5 退款中、6 已退款 |
| 5 退款中 | 4 已完成（驳回退款）、6 已退款 |

状态更新采用 `WHERE status = 期望值` 的条件更新；支付回调与超时关单竞态以 CAS 结果为准。

### 4.3 金额、库存与佣金

- 下单金额按 `scene_products.price`（若 `scene_id` 命中）或 SKU 价格重算，拒绝任意前端金额字段。
- 库存扣减经 `product_stock_deduct` 以 `orderNo` 作 `ref_id` 幂等；取消/退款经 `product_stock_rollback` 按 `orderNo` 逐条回补。
- `agent_id` 非空时校验 `agent_product_scopes` 并按最高匹配佣金率写入 `agent_sales_records`；订单进入 `6` 时置佣金记录 `status=2`。
- `orderNo` 唯一约束 `(tenant_id, order_no)` 保证同单号重复请求直接返回已有结果，不重复扣减。

---

## 5. 数据模型

| 表 | 职责 |
| --- | --- |
| `orders` | 订单主表：订单号、场景/代理/分享归因、金额、状态、收货信息与时间戳 |
| `order_items` | 订单明细：商品与规格快照、单价、数量、小计 |
| `agent_sales_records` | 代理商销售与佣金记录，随订单生成供 `agent` 模块读取 |

DDL：`database/schema/0015_order_domain.sql`；RPC：`0016_order_rpc.sql`；增量迁移：`database/migrations/0027`、`0028`；权限与菜单种子：`database/seeds/0001_permissions.sql`、`0006_order_menu_seed.sql`。

---

## 6. 端点契约

云函数 `cloudfunctions/order/`（HTTP 路径 `/order`），全部 `POST`，常量见 `order.contracts.ts` 的 `OrderEndpoint`。

| 端点（相对 `/order`） | 权限 |
| --- | --- |
| `/orders/list` | `order:read` |
| `/orders/get` | `order:read` |
| `/orders/create` | `order:update` |
| `/orders/transition` | `order:update` |

---

### 6.1 对外公开只读端点（小程序等外部程序）

**调用方法**

- 请求地址：`POST https://<CLOUDBASE_ENV_ID>.service.tcloudbase.com/order/public/...`；同源前端可用相对路径 `/order/public/...`。`<CLOUDBASE_ENV_ID>` 取当前云开发环境 ID。
- 请求头：`Content-Type: application/json`；无需会话 Cookie、`x-csrf-token`、API Key 或签名。
- 请求体：JSON 对象（无参数端点传 `{}`）；租户由服务端按固定单租户回填，忽略客户端传入的 `tenantId`。
- 限流：按客户端 IP 60 次/分钟，超限返回 `429 RATE_LIMITED`。
- 响应包络：V4 四字段 JSON；成功 `{ "requestId": "...", "result": ... }`，失败 `{ "requestId": "...", "code": "...", "message": "..." }`。
- 公开面仅只读，状态过滤与字段白名单由 `order_public_` 系列 RPC 在数据库层强制；管理面写操作须经会话权限守卫，不在公开面暴露。

**错误码**

| HTTP | code | 说明 |
| --- | --- | --- |
| 400 | `PARAMS_INVALID` | 请求体非 JSON 对象或字段不合法，首个非法字段见 `message` |
| 404 | `NOT_FOUND` | 资源不存在或已下架（仅详情/状态类端点） |
| 429 | `RATE_LIMITED` | 超过 60 次/分钟 IP 限流 |
| 500 | `INTERNAL_ERROR` | 服务端异常，仅返回固定文案，不回显数据库错误 |

**端点与参数**

#### `POST /order/public/status`

- 请求参数：

| 字段 | 类型 | 必填 | 约束 | 说明 |
| --- | --- | --- | --- | --- |
| `orderNo` | string | 是 | 1–64 字符 | 订单号 |

- 返回 `result.item`（`PublicOrderStatus`）；不存在返回 `404 NOT_FOUND`。不含收货人姓名/电话/地址、代理商与场景归因、佣金字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `orderNo` | string | 订单号 |
| `status` | `1 \| 2 \| 3 \| 4 \| 5 \| 6 \| 7` | `1` 待付款、`2` 待发货、`3` 已发货、`4` 已完成、`5` 退款中、`6` 已退款、`7` 已取消 |
| `statusLabel` | string | 状态中文标签 |
| `totalAmount` | string | 订单总额，两位小数字符串 |
| `paidAmount` | string | 实付金额，两位小数字符串 |
| `createdAt` | string | 创建时间，UTC ISO 字符串 |
| `paidAt` / `shippedAt` / `finishedAt` | string \| null | 支付、发货、完成时间，未发生时为 `null` |
| `items` | `Array<{ spuTitle, skuName, price, quantity, total }>` | 商品明细快照，`price` 与 `total` 为两位小数字符串 |

请求示例：

```json
{ "orderNo": "ORDER202612250001" }
```

返回示例：

```json
{ "requestId": "req-1", "result": { "item": { "orderNo": "ORDER202612250001", "status": 2, "statusLabel": "待发货", "totalAmount": "9.90", "paidAmount": "9.90", "createdAt": "2026-12-25T00:00:00Z", "paidAt": "2026-12-25T00:01:00Z", "shippedAt": null, "finishedAt": null, "items": [{ "spuTitle": "示例商品", "skuName": "默认", "price": "9.90", "quantity": 1, "total": "9.90" }] } } }
```

## 7. 关键时序

```text
POST /order/orders/create（orderNo、SKU、数量、收货信息）
  → order_create（事务）
    → product_sku_resolve_for_order 校验上架与价格
    → 场景价覆盖 + agent_product_scopes 校验
    → product_stock_deduct 扣库存（ref_id=orderNo）
    → 写 orders / order_items / agent_sales_records
支付成功 → payment_callback_apply → order_transition(id, 2) → 待发货
退款成功 → payment_refund_callback_apply → order_transition(id, 6) → product_stock_rollback + 佣金作废
```

---

## 8. 权限、租户与安全设计说明

- 守卫链：来源 CIDR、JSON 内容类型、限流、会话 `OrderPermission.READ/UPDATE`、固定单租户。
- 所有业务写入经数据库函数事务，异常块整体回滚并返回业务错误码；SQL 参数化，不拼接；`eslint-disable` 与双重断言禁用。
- 支付回调不直接操作订单表，统一由 `payment` 模块验签后调用 `order_transition`。

---

## 9. 异常、边界与降级

| 场景 | 处理 |
| --- | --- |
| SKU 不存在或已下架 | 404 `NOT_FOUND` |
| 库存不足、商品不在代理商范围 | 400 `VALIDATION`，订单整体回滚 |
| 非法状态流转 | 400 `VALIDATION` |
| 重复订单号 | 幂等返回已有订单，不重复扣减 |

---

## 10. 成功指标

- 库存超卖与重复扣减为 0；订单状态不跳跃；退款后佣金与库存一致。
- `pnpm run lint` / `typecheck` / `test` / `build` / `cloudbase:build` / `cloudbase:verify` 通过。

---

## 11. 开放问题

- 物流配送模板与运费规则、售后申请单、发货回调与即时配送接入；订单超时关单定时任务调度入口（当前提供 `/internal/timeout-close` 管理端点）。

---
