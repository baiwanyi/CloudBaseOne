# 场景值分销与接龙收款模块（scene）

| 元数据 | 值 |
| --- | --- |
| 状态 | 部分实施（场景商品定价已上线，场景主体与接龙收款待扩展） |
| 版本 | 1.0.0 |
| 日期 | 2026-12-25 |
| 适用范围 | `modules/mall/scene/`、`cloudfunctions/scene/`、`modules/mall/scene/database/` |
| 模块名 | `scene` |
| 权限码 | `scene:read`、`scene:update`（定义于 `scene.contracts.ts`） |
| 代码基准 | 以当前代码实际实现为准；文档与代码冲突时以代码为准并同步修订文档 |

> 目录归属约束见 [`docs/guide-custom-module.md`](../../docs/guide-custom-module.md) §3.1、§4.8。

---

## 1. 模块定位与边界

### 1.1 职责

承载场景值分销与基于场景值的接龙收款能力。当前已实施「场景商品独立定价、推荐位与独立库存」的配置管理与订单侧场景价重算；场景主体、场景码、访问统计与接龙活动/参与记录属于后续扩展范围。

### 1.2 用户与场景

| 角色 | 场景 |
| --- | --- |
| 具备 `scene:read` 的会话 | 按场景筛选查看场景商品定价、推荐位与库存 |
| 具备 `scene:update` 的会话 | 新增、编辑、移除场景商品配置 |

### 1.3 非目标与当前未实施项

| 项 | 状态 |
| --- | --- |
| 场景主体（`scene_list`）、场景码、访问日志与日销统计 | 未实施，规划中 |
| 接龙活动、接龙商品、参与记录与 CSV 导出 | 未实施，规划中 |
| 小程序端场景判定与展示 | 未实施，由小程序端消费端承担 |

### 1.4 依赖模块

依赖 `product` 提供商品只读选项（经契约端点 `/product/products/list` 调用，不 import 模块内部文件）；`order` 在下单时经 `scene_products` 读取场景价并累加 `sold_count`。

---

## 2. 用户故事

1. 作为运营人员，我为指定场景配置商品专属售价，使渠道内下单按场景价重算金额。
2. 作为运营人员，我设置场景推荐位与排序，并维护场景独立库存。
3. 作为运营人员，我从场景移除某商品，使后续订单回退到 SKU 单价。

---

## 3. 功能清单与优先级

| 功能 | 落点 | 优先级 | 验收标准 |
| --- | --- | --- | --- |
| 场景商品列表与筛选 | `/scene/products` | P0 | 按场景 ID 筛选，展示场景价、推荐标记、库存与已售 |
| 场景商品新增/编辑 | `SceneProductDialog.tsx` | P0 | 场景与商品必填，价格非负；同场景同商品重复返回 409 |
| 场景商品移除 | `/scene/products/delete` | P0 | 二次确认后删除，不影响历史订单快照 |

---

## 4. 关键业务规则与状态机

- 场景价覆盖 SKU 单价：`order_create` 在 `scene_id` 非空时读取 `scene_products.price_cents`，否则使用 `product_sku_resolve_for_order` 返回的 SKU 价格。
- `scene_products` 仅通过 `spu_id` 弱引用商品主数据，不建跨模块外键；RPC 校验商品存在性。
- 订单全额退款将触发 `order_transition` 作废 `agent_sales_records` 与库存回滚；订单完成时按场景累加 `sold_count`（当前由 `order_transition` 在 `scene_id` 非空时更新）。

---

## 5. 数据模型

| 表 | 职责 |
| --- | --- |
| `scene_products` | 场景商品：价格、推荐标记、推荐排序、独立库存、已售数量；`(tenant_id, scene_id, spu_id)` 唯一 |

DDL：`database/schema/0011_scene_domain.sql`；RPC：`0012_scene_rpc.sql`；增量迁移：`database/migrations/0023`、`0024`；权限与菜单种子：`database/seeds/0001_permissions.sql`、`0004_scene_menu_seed.sql`。

---

## 6. 端点契约

云函数 `cloudfunctions/scene/`（HTTP 路径 `/scene`），全部 `POST`，常量见 `scene.contracts.ts` 的 `SceneEndpoint`。

| 端点（相对 `/scene`） | 权限 |
| --- | --- |
| `/products/list` | `scene:read` |
| `/products/upsert` | `scene:update` |
| `/products/delete` | `scene:update` |

---

### API 接口

**调用方法**

- 请求地址：`POST https://<CLOUDBASE_ENV_ID>.service.tcloudbase.com/scene/public/...`；同源前端可用相对路径 `/scene/public/...`。`<CLOUDBASE_ENV_ID>` 取当前云开发环境 ID。
- 请求头：`Content-Type: application/json`；无需 Bearer 身份、API Key 或签名。
- 请求体：JSON 对象（无参数端点传 `{}`）；租户由服务端按固定单租户回填，忽略客户端传入的 `tenantId`。
- 限流：按客户端 IP 60 次/分钟，超限返回 `429 RATE_LIMITED`。
- 响应包络：V4 四字段 JSON；成功 `{ "requestId": "...", "result": ... }`，失败 `{ "requestId": "...", "code": "...", "message": "..." }`。
- 公开面仅只读，状态过滤与字段白名单由 `scene_public_` 系列 RPC 在数据库层强制；管理面写操作须经会话权限守卫，不在公开面暴露。

**错误码**

| HTTP | code | 说明 |
| --- | --- | --- |
| 400 | `PARAMS_INVALID` | 请求体非 JSON 对象或字段不合法，首个非法字段见 `message` |
| 404 | `NOT_FOUND` | 资源不存在或已下架（仅详情/状态类端点） |
| 429 | `RATE_LIMITED` | 超过 60 次/分钟 IP 限流 |
| 500 | `INTERNAL_ERROR` | 服务端异常，仅返回固定文案，不回显数据库错误 |

**端点与参数**

#### `POST /scene/public/products/list`

- 请求参数：

| 字段 | 类型 | 必填 | 约束 | 说明 |
| --- | --- | --- | --- | --- |
| `sceneId` | number | 是 | 正整数 | 场景 ID |

- 返回 `result.items`（`PublicSceneProductItem[]`），按推荐标记与推荐排序升序，仅含上架商品：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `spuId` | number | 商品 SPU ID |
| `spuTitle` | string | 商品标题 |
| `spuCode` | string \| null | 商品编码 |
| `priceCents` | number | 场景价，整数分（BIGINT） |
| `suggestPriceCents` | number | 商品建议售价，整数分（BIGINT） |
| `cover` | string \| null | 商品封面图 URL |
| `isRecommend` | boolean | 是否推荐 |
| `recommendSort` | number | 推荐排序值 |
| `stock` | number | 场景独立库存 |
| `soldCount` | number | 场景已售数量 |

请求示例：

```json
{ "sceneId": 5 }
```

返回示例：

```json
{ "requestId": "req-1", "result": { "items": [{ "spuId": 100, "spuTitle": "示例商品", "priceCents": 880, "suggestPriceCents": 990, "isRecommend": true, "stock": 3, "soldCount": 1 }] } }
```

#### `POST /scene/public/products/resolve`

- 请求参数：

| 字段 | 类型 | 必填 | 约束 | 说明 |
| --- | --- | --- | --- | --- |
| `sceneId` | number | 是 | 正整数 | 场景 ID |
| `spuId` | number | 是 | 正整数 | 商品 SPU ID |

- 返回 `result.item`（`PublicScenePriceResult \| null`）；无场景价配置时返回 `null`，消费端回退 SKU 单价：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `spuId` | number | 商品 SPU ID |
| `sceneId` | number | 场景 ID |
| `priceCents` | number | 场景价，整数分（BIGINT） |
| `stock` | number | 场景独立库存 |
| `soldCount` | number | 场景已售数量 |

请求示例：

```json
{ "sceneId": 5, "spuId": 100 }
```

返回示例：

```json
{ "requestId": "req-2", "result": { "item": { "spuId": 100, "sceneId": 5, "priceCents": 880, "stock": 3, "soldCount": 1 } } }
```

## 7. 关键时序

```text
运营配置场景商品 → POST /scene/products/upsert → scene_product_upsert（校验商品存在与唯一性）
顾客下单（带 sceneId）→ order_create → 读取 scene_products.price_cents 重算金额 → 扣减商品库存
```

---

## 8. 权限、租户与安全设计说明

- 守卫链：来源 CIDR、JSON 内容类型、令牌桶限流、Bearer 身份与权限码 `ScenePermission.READ/UPDATE`、租户由身份推导。
- RDB 显式 `GATEWAY` 接入；RPC 固定 `search_path`、撤销 `PUBLIC`、仅授予 `service_role`；入参 zod 校验，非法字段归一为 400。

---

## 9. 异常、边界与降级

| 场景 | 处理 |
| --- | --- |
| 商品不存在 | 400 `VALIDATION` |
| 同场景同商品重复配置 | 409 `CONFLICT` |
| 场景价未配置 | 订单回退 SKU 单价，不阻断下单 |

---

## 10. 成功指标

- 场景商品配置保存后列表与订单场景下单价一致。
- `pnpm run lint` / `typecheck` / `test` / `build` / `cloudbase:build` / `cloudbase:verify` 通过。

---

## 11. 开放问题

- 场景主体、场景码生成与扫码访问埋点；接龙收款活动与 CSV 导出；场景独立库存与商品库存的扣减口径是否并行。

---
