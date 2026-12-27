# 会员体系模块（member）

| 元数据 | 值 |
| --- | --- |
| 状态 | 已实施基础账本（会员列表/详情/三账本流水与内部账本写入；等级、签到、权益卡、注销待后续批次） |
| 版本 | 1.0.0 |
| 日期 | 2026-12-26 |
| 适用范围 | `modules/mall/member/`、`cloudfunctions/member/`、`modules/mall/member/database/schema/0014_member_domain.sql`、`0015_member_rpc.sql`、`0016_member_read_rpc.sql` |
| 模块名 | `member` |
| 权限码 | `member:read`、`member:update`（定义于 `member.contracts.ts`） |
| 代码基准 | 以当前代码实际实现为准；文档与代码冲突时以代码为准并同步修订文档 |

> 目录归属约束见 [`docs/guide-custom-module.md`](../../docs/guide-custom-module.md) §3.1、§4.8。

---

## 1. 模块定位与边界

### 1.1 职责

以微信 openid 识别会员并维护三条独立账本：成长值（等级评定）、积分（营销权益）、储值余额（本金 + 赠送）。会员主体与账本均按租户隔离，账本写入以客户行锁串行化并按订单幂等键去重。

### 1.2 用户与场景

| 角色 | 场景 |
| --- | --- |
| 具备 `member:read` 的会话 | 按关键词分页查询会员、查看详情与三条账本流水分页 |
| 内部云函数（持 `MEMBER_ADMIN_KEY`） | 按 openid 识别/建档会员，幂等写入成长值/积分/储值流水 |

### 1.3 非目标与当前未实施项

- 会员等级自动升降、签到、权益卡、注销匿名化、储值充值订单与支付回调联动：未实施（阶段 3.3）。
- 顾客端 `business.member.*` 接口与小程序会员卡页面：未实施（依赖小程序登录态）。
- 手机号加密存储由调用方加密后经内部建档接口写入，当前模块不提供手机号明文读取与脱敏展示。

### 1.4 依赖模块

数据库底座（`cbos.customer` 等七表与 RLS）、`packages/fn` 的 Bearer 身份解析与租户 RPC 调用器；后续由订单与支付模块调用内部账本写入接口。

---

## 2. 用户故事

1. 运营或客服人员按 openid/昵称搜索会员并查看成长值、积分与储值余额。
2. 客服人员按账本类型分页查看会员流水，核对变动前后值、订单号与操作人。
3. 订单/支付云函数在支付、退款、充值等场景中幂等写入三条账本，重复回调复用原流水。
4. 会员管理系统按 openid 自动识别或更新顾客档案。

---

## 3. 功能清单与优先级

| 功能 | 落点 | 优先级 | 验收标准 |
| --- | --- | --- | --- |
| 会员列表 | `MembersTable.tsx` → `POST /members/list` | P0 | 关键词搜索 openid/昵称，分页返回脱敏 DTO |
| 会员详情 | `MemberDetailDialog.tsx` → `POST /members/get` | P0 | 主体资料 + 成长值/积分/本金/赠送余额汇总 |
| 账本流水 | `MemberDetailDialog.tsx` → `POST /members/ledger/list` | P0 | growth/point/wallet 三种流水分页，字段完整 |
| 内部识别与建档 | `POST /internal/customer/resolve`、`/internal/customer/upsert` | P0 | openid 白名单校验，更新保留未传字段 |
| 内部账本写入 | `POST /internal/growth\|point\|wallet/apply` | P0 | 订单幂等键去重，负余额拒绝 |
| 等级/签到/权益卡/注销 | — | P1 | 阶段 3.3 实施 |

---

## 4. 关键业务规则与状态机

### 4.1 三条独立账本

| 账本 | 表 | 写入 RPC | 幂等唯一键 |
| --- | --- | --- | --- |
| 成长值 | `member_growth_log` | `member_growth_apply` | `(tenant_id, customer_id, order_id, type, COALESCE(refund_no,'')) WHERE order_id IS NOT NULL` |
| 积分 | `member_point_log` | `member_point_apply` | 同上 (`uq_member_point_order`) |
| 储值 | `member_wallet_ledger` + `member_wallet` | `member_wallet_apply` | 同上 (`uq_member_wallet_ledger_order`) |

- 每次账本写入先对 `customer` 行 `FOR UPDATE`，再按 `order_id/type/refund_no` 查已有流水；命中直接返回原流水且 `idempotent=true`。
- `before_amount` 取该客户最近一条流水的 `after_amount`（无流水从 0 起算），`after_amount = before + change`，成长值/积分/储值均拒绝负余额。
- 储值余额分本金 `balance_cents` 与赠送 `bonus_balance_cents`，`version` 每次变动自增；储值流水记录本金/赠送各自的变动前后值。
- 流水类型：成长值 `EARN/REFUND_REVERSE/ADJUST`；积分 `EARN/USE/EXPIRE/REFUND_REVERSE/ADJUST`；储值 `RECHARGE/CONSUME/REFUND/BONUS/ADJUST/REVERSE`。

### 4.2 读取与脱敏

- 余额汇总 `member_balance_get`：成长值/积分取各自最新流水 `after_amount`，钱包取快照，无记录回 0。
- 响应 DTO 不返回完整 openid 与手机号密文；`openidMasked` 对长度 > 8 的值保留前 4 后 4 位，否则整体 `***`。

---

## 5. 数据模型

| 表 | 职责 |
| --- | --- |
| `customer` | 会员主体：`(tenant_id, openid)` 唯一、手机号密文列、生日、状态 |
| `member_level` | 等级配置：阈值、折扣率、积分倍率（阶段 3.3 使用） |
| `member_growth_log` | 成长值流水（before/after/change、订单与退款号） |
| `member_point_log` | 积分流水（含 `valid_until`） |
| `member_wallet` | 储值快照：本金/赠送余额与 version 乐观锁 |
| `member_wallet_ledger` | 储值流水：本金/赠送变动前后值 |
| `member_consent` | 隐私同意记录（阶段 3.3 使用） |

DDL：`modules/mall/member/database/schema/0014_member_domain.sql`、`migrations/0056_member_domain.sql`；RPC：`0015_member_rpc.sql`、`0016_member_read_rpc.sql`（对应迁移 `0057`、`0058`）；菜单种子：`database/seeds/0007_member_menu_seed.sql`。七表全部 ENABLE + FORCE RLS（`tenant_isolation`）。

---

## 6. 端点契约

云函数 `cloudfunctions/member/`（HTTP 路径 `/member`），全部 `POST`，常量见 `member.contracts.ts` 的 `MemberEndpoint`。

| 端点（相对 `/member`） | 鉴权 | 说明 |
| --- | --- | --- |
| `/members/list` | 会话 `member:read` | 会员分页列表（keyword、page、pageSize） |
| `/members/get` | 会话 `member:read` | 会员详情（`item` + `balance`） |
| `/members/ledger/list` | 会话 `member:read` | 账本流水分页（customerId、ledger、page、pageSize） |
| `/internal/customer/resolve` | 内部密钥 | 按 openid 查询会员，不存在返回 `item: null` |
| `/internal/customer/upsert` | 内部密钥 | 按 openid 建档/更新会员，返回脱敏 `item` |
| `/internal/growth/apply` | 内部密钥 | 成长值入账（customerId、type、changeAmount、orderId?、refundNo?） |
| `/internal/point/apply` | 内部密钥 | 积分入账（另含 validUntil?） |
| `/internal/wallet/apply` | 内部密钥 | 储值入账（amountCents?、bonusAmountCents?、type 等） |

### API 接口

**调用方法**

- 请求地址：管理读端点 `POST https://<CLOUDBASE_ENV_ID>.service.tcloudbase.com/member/members/...`；同源前端可用相对路径 `/member/members/...`。
- 管理读端点请求头：`Content-Type: application/json`、`Authorization: Bearer <CloudBase Auth 访问令牌>`；租户由服务端身份推导。
- 内部端点请求头：`Content-Type: application/json`、`Authorization: Bearer <MEMBER_ADMIN_KEY>`，仅供服务端云函数调用。
- 限流：按会话用户或内部密钥 120 次/分钟，超限返回 `429 RATE_LIMITED`。
- 响应包络：V4 四字段 JSON；成功 `{ "requestId": "...", "result": ... }`，失败 `{ "requestId": "...", "code": "...", "message": "..." }`。

**错误码**

| HTTP | code | 说明 |
| --- | --- | --- |
| 400 | `PARAMS_INVALID` | 请求体非 JSON 对象或字段不合法 |
| 400 | `VALIDATION` | 内部 RPC 写入被业务规则拒绝（类型/金额非法等） |
| 401 | `AUTH_MISSING` / `AUTH_INVALID` | 缺少 Bearer，或内部管理密钥无效 |
| 403 | `AUTH_FORBIDDEN` | 缺少 `member:read` 权限或来源不在白名单 |
| 404 | `NOT_FOUND` | 会员不存在 |
| 422 | `INSUFFICIENT` / `INSUFFICIENT_BALANCE` | 成长值/积分余额不足或储值余额不足 |
| 429 | `RATE_LIMITED` | 超过限流阈值 |
| 503 | `SERVICE_UNAVAILABLE` | 会员账本 RPC 暂不可用 |
| 500 | `INTERNAL_ERROR` | 未识别异常，仅返回固定文案 |

**端点与参数**

#### `POST /member/members/list`

- 请求参数：`keyword`（string，可选，≤64）、`page`（number，默认 1）、`pageSize`（number，默认 20，1–100）。
- 返回 `result.items`（`MemberItem[]`：`id`、`openidMasked`、`unionId`、`nickname`、`avatar`、`birthday`、`status`、`createdAt`、`updatedAt`）、`total`、`page`、`pageSize`。

#### `POST /member/members/get`

- 请求参数：`id`（number，必填，正整数）。
- 返回 `result.item`（`MemberItem`）与 `result.balance`（`growthAmount`、`pointAmount`、`balanceCents`、`bonusBalanceCents`、`walletVersion`）。

#### `POST /member/members/ledger/list`

- 请求参数：`customerId`（number，必填）、`ledger`（`growth | point | wallet`，必填）、`page`、`pageSize`（1–100）。
- 返回 `result.items`（按账本字段不同）、`total`、`page`、`pageSize`。

#### `POST /member/internal/wallet/apply`

- 请求参数：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `customerId` | number | 是 | 会员 ID |
| `type` | `RECHARGE \| CONSUME \| REFUND \| BONUS \| ADJUST \| REVERSE` | 是 | 流水类型 |
| `amountCents` | number | 否 | 本金有符号变动（整数分） |
| `bonusAmountCents` | number | 否 | 赠送有符号变动（整数分） |
| `orderId` | number \| null | 否 | 订单 ID，用于幂等键 |
| `refundNo` | string \| null | 否 | 退款单号，用于幂等键 |
| `operator` | string \| null | 否 | 操作人，缺省为 `internal:<keyId>` |

- 返回 `result`：`idempotent`、`ledgerId`、`balanceCents`、`bonusBalanceCents`、`version`。

返回示例：

```json
{ "requestId": "req-1", "result": { "idempotent": false, "ledgerId": 12, "balanceCents": 700, "bonusBalanceCents": 50, "version": 4 } }
```

## 7. 关键时序

```text
POST /member/internal/customer/upsert（openid + 资料）
  → member_customer_upsert（ON CONFLICT 更新并保留未传字段）
  → 返回脱敏 item
支付成功（订单/支付函数） → POST /member/internal/growth/apply（EARN）
  → member_growth_apply（FOR UPDATE + 订单幂等键）
  → 返回 idempotent/ledgerId/afterAmount
退款 → POST /member/internal/point/apply（REFUND_REVERSE）或 wallet/apply（REVERSE）
后台查看：POST /member/members/list → /members/get → /members/ledger/list
```

---

## 8. 权限、租户与安全设计说明

- 守卫链：来源 CIDR、JSON 内容类型、限流、Bearer 身份与权限码 `MemberPermission.READ`、租户由身份推导；内部路由改用 `MEMBER_ADMIN_KEY` 常量时间校验。
- 所有写入经数据库函数事务并对客户行加锁，异常整体回滚；SQL 参数化，不拼接；禁用 `eslint-disable` 与双重断言。
- 【安全设计说明】
  1. **机制**：防止跨租户会员数据泄露、账本被越权写入与 openid 外泄。
  2. **实现**：七表 ENABLE + FORCE RLS；管理读端点需 `member:read`；内部写端点仅接受内部管理密钥；DTO 脱敏 openid 且不输出手机号密文；幂等唯一索引避免重复记账。
  3. **配置阈值**：储值单笔金额上限复用 `MAX_AMOUNT_CENTS`；积分/成长值单笔变动上限 ±999,999,999；openid 白名单 `^[A-Za-z0-9_-]{1,64}$`。
  4. **合规引用**：openid/手机号/生日属个人信息，手机号以密文存储；后续注销与同意记录按阶段 3.3 补齐。
  5. **潜在风险**：储值余额属预付资金，退款规则待法务确认；当前未提供管理端人工调账端点，调整需经内部接口。

---

## 9. 异常、边界与降级

| 场景 | 处理 |
| --- | --- |
| 会员不存在 | 管理详情 404 `NOT_FOUND`；内部 apply 返回 404 |
| 重复订单回调 | 返回 `idempotent=true` 与原流水，不新增记录 |
| 积分/成长值扣减为负 | 422 `INSUFFICIENT` |
| 储值本金或赠送扣减为负 | 422 `INSUFFICIENT_BALANCE` |
| 记账 RPC 不可用 | 503 `SERVICE_UNAVAILABLE`，响应不暴露底层错误 |
| 缺少内部密钥 | 401 `AUTH_MISSING`，无效密钥 401 `AUTH_INVALID` |

---

## 10. 成功指标

- 同一订单重复写入账本仅产生一条流水；三账本余额与流水续算一致；无跨租户访问。
- `pnpm run lint` / `typecheck` / `test` / `build` / `cloudbase:build` / `cloudbase:verify` 通过。

---

## 11. 开放问题

- 等级自动升降与保级定时任务、积分过期任务与到期提醒、每日签到、会员权益卡、注销匿名化与同意记录接口。
- 储值充值订单 `recharge_order` 与支付回调联动、订单/积分抵现接入会员账本。
- 顾客端 `business.member.*` 接口（依赖小程序 openid 登录态）。
