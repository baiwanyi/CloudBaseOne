# 代理商体系模块（agent）

| 元数据 | 值 |
| --- | --- |
| 状态 | 部分实施（代理商商品范围已上线，代理商主体与提现待扩展） |
| 版本 | 1.0.0 |
| 日期 | 2026-12-25 |
| 适用范围 | `modules/agent/`、`cloudfunctions/agent/`、`modules/agent/database/` |
| 模块名 | `agent` |
| 权限码 | `agent:read`、`agent:update`（定义于 `agent.contracts.ts`） |
| 事实来源 | 以当前代码实际实现为准；文档与代码冲突时以代码为准并同步修订文档 |

> 目录归属约束见 [`docs/guide-custom-module.md`](../../docs/guide-custom-module.md) §3.1、§4.8。

---

## 1. 模块定位与边界

### 1.1 职责

承载代理商分销体系。当前已实施「代理商商品范围与佣金比例配置」，并在订单创建时按匹配范围校验商品可见性、按范围最高佣金比例写入 `agent_sales_records`；订单退款时佣金记录作废。完整代理商主体、等级、团队、二级返佣与提现属于后续扩展范围。

### 1.2 用户与场景

| 角色 | 场景 |
| --- | --- |
| 具备 `agent:read` 的会话 | 按代理商 ID 查看商品范围与佣金比例 |
| 具备 `agent:update` 的会话 | 新增、编辑、移除代理商商品范围 |

### 1.3 非目标与当前未实施项

| 项 | 状态 |
| --- | --- |
| 代理商主体、等级、邀请审核、团队关系 | 未实施，规划中 |
| 二级返佣、佣金结算周期、提现与 withdrawal 审批 | 未实施，规划中 |
| 代理商公告与推广任务 | 未实施，规划中 |

### 1.4 依赖模块

依赖 `product` 提供分类/品牌/商品编码选项；`order` 在下单时读取 `agent_product_scopes` 校验可见性并写入 `agent_sales_records`；`scene` 的场景归属代理商关系待扩展。

---

## 2. 用户故事

1. 作为运营人员，我为代理商配置允许销售的分类、品牌或指定商品编码，并设置佣金比例。
2. 作为运营人员，下单时若商品不在代理商范围内，明确拒绝并提示；在范围内则按配置记录佣金。
3. 作为运营人员，订单退款后对应佣金记录自动作废，避免重复结算。

---

## 3. 功能清单与优先级

| 功能 | 落点 | 优先级 | 验收标准 |
| --- | --- | --- | --- |
| 代理商范围列表与筛选 | `/agent/scopes` | P0 | 按代理商 ID 筛选；展示范围类型、引用与佣金比例 |
| 范围新增/编辑 | `AgentScopeDialog.tsx` | P0 | 分类/品牌/编码商品三选一；佣金比例 0–1；引用须存在 |
| 范围删除 | `/agent/scopes/delete` | P0 | 二次确认后删除，不影响历史订单归因 |

---

## 4. 关键业务规则与状态机

- 范围类型：`1=分类`、`2=品牌`、`3=编码商品(SPU code)`。类型 1/2 引用 `ref_id`，类型 3 引用 `ref_code`，唯一约束 `(tenant_id, agent_id, type, ref_code)` 与 `(tenant_id, agent_id, ref_id) WHERE type IN (1,2)` 防重复。
- 佣金比例介于 `0` 与 `1`；代理商配置了范围时，`order_create` 要求订单商品至少匹配一条范围，否则返回 `VALIDATION`「商品不在代理商销售范围内」。
- 订单创建按该代理商所有范围的最大佣金率计算 `commission = round(total_amount * rate, 2)`，写入 `agent_sales_records`（`status=0` 待结算）；全额退款回调使订单进入 `6 已退款`，同事务将未结算佣金置 `status=2` 已作废。

---

## 5. 数据模型

| 表 | 归属 | 职责 |
| --- | --- | --- |
| `agent_product_scopes` | `agent` | 代理商商品范围与佣金比例 |
| `agent_sales_records` | `order` 模块数据库，供 `agent` 只读 | 随订单生成的代理商销售与佣金记录 |

DDL：`database/schema/0013_agent_domain.sql`；RPC：`0014_agent_rpc.sql`；增量迁移：`0025`、`0026`；权限与菜单种子：`database/seeds/0001_permissions.sql`、`0005_agent_menu_seed.sql`。

---

## 6. 端点契约

云函数 `cloudfunctions/agent/`（HTTP 路径 `/agent`），全部 `POST`，常量见 `agent.contracts.ts` 的 `AgentEndpoint`。

| 端点（相对 `/agent`） | 权限 |
| --- | --- |
| `/scopes/list` | `agent:read` |
| `/scopes/upsert` | `agent:update` |
| `/scopes/delete` | `agent:update` |

---

### 6.1 对外公开只读端点（小程序等外部程序）

**调用方法**

- 请求地址：`POST https://<CLOUDBASE_ENV_ID>.service.tcloudbase.com/agent/public/...`；同源前端可用相对路径 `/agent/public/...`。`<CLOUDBASE_ENV_ID>` 取当前云开发环境 ID。
- 请求头：`Content-Type: application/json`；无需会话 Cookie、`x-csrf-token`、API Key 或签名。
- 请求体：JSON 对象（无参数端点传 `{}`）；租户由服务端按固定单租户回填，忽略客户端传入的 `tenantId`。
- 限流：按客户端 IP 60 次/分钟，超限返回 `429 RATE_LIMITED`。
- 响应包络：V4 四字段 JSON；成功 `{ "requestId": "...", "result": ... }`，失败 `{ "requestId": "...", "code": "...", "message": "..." }`。
- 公开面仅只读，状态过滤与字段白名单由 `agent_public_` 系列 RPC 在数据库层强制；管理面写操作须经会话权限守卫，不在公开面暴露。

**错误码**

| HTTP | code | 说明 |
| --- | --- | --- |
| 400 | `PARAMS_INVALID` | 请求体非 JSON 对象或字段不合法，首个非法字段见 `message` |
| 404 | `NOT_FOUND` | 资源不存在或已下架（仅详情/状态类端点） |
| 429 | `RATE_LIMITED` | 超过 60 次/分钟 IP 限流 |
| 500 | `INTERNAL_ERROR` | 服务端异常，仅返回固定文案，不回显数据库错误 |

**端点与参数**

#### `POST /agent/public/scopes`

- 请求参数：

| 字段 | 类型 | 必填 | 约束 | 说明 |
| --- | --- | --- | --- | --- |
| `agentId` | number | 是 | 正整数 | 代理商 ID |

- 返回 `result.items`（`PublicAgentScopeItem[]`），仅用于展示代理商可见商品范围，不返回佣金比例与审计字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | number | 范围记录 ID |
| `type` | `1 \| 2 \| 3` | `1` 分类、`2` 品牌、`3` 编码商品 |
| `refId` | number \| null | 分类或品牌 ID；`type=3` 时为 `null` |
| `refCode` | string \| null | 商品编码；`type=1/2` 时为 `null` |

请求示例：

```json
{ "agentId": 3 }
```

返回示例：

```json
{ "requestId": "req-1", "result": { "items": [{ "id": 1, "type": 1, "refId": 2, "refCode": null }] } }
```

## 7. 关键时序

```text
配置范围 → POST /agent/scopes/upsert → agent_scope_upsert（校验分类/品牌/编码存在）
订单创建 → order_create → 校验 agent_product_scopes 匹配 → 写入 agent_sales_records
全额退款 → payment_refund_callback_apply → order_transition(6) → 佣金记录置 2（已作废）
```

---

## 8. 权限、租户与安全设计说明

- 守卫链与 `product` 同构：来源 CIDR、JSON、限流、会话 `AgentPermission.READ/UPDATE`、固定单租户。
- 范围引用仅通过 ID/编码弱引用商品主数据，不建跨模块外键；RPC 固定 `search_path`，撤销 `PUBLIC`。

---

## 9. 异常、边界与降级

| 场景 | 处理 |
| --- | --- |
| 分类/品牌/商品编码不存在 | 400 `VALIDATION` |
| 同代理商重复配置同一范围 | 409 `CONFLICT` |
| 订单商品不在代理商范围内 | 400 `VALIDATION`，订单不创建且库存不扣减 |

---

## 10. 成功指标

- 范围内下单生成唯一佣金记录，退款后佣金作废，无重复出款风险。
- `pnpm run lint` / `typecheck` / `test` / `build` / `cloudbase:build` / `cloudbase:verify` 通过。

---

## 11. 开放问题

- 代理商主体与结算账户、等级升降、二级返佣比例计算、团队关系与提现审批矩阵；结算周期与打款校验流程。

---
