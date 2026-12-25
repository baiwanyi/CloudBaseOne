# 场景值分销与接龙收款模块（scene）

| 元数据 | 值 |
| --- | --- |
| 状态 | 部分实施（场景商品定价已上线，场景主体与接龙收款待扩展） |
| 版本 | 1.0.0 |
| 日期 | 2026-12-25 |
| 适用范围 | `modules/scene/`、`cloudfunctions/scene/`、`modules/scene/database/` |
| 模块名 | `scene` |
| 权限码 | `scene:read`、`scene:update`（定义于 `scene.contracts.ts`） |
| 事实来源 | 以当前代码实际实现为准；文档与代码冲突时以代码为准并同步修订文档 |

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

- 场景价覆盖 SKU 单价：`order_create` 在 `scene_id` 非空时读取 `scene_products.price`，否则使用 `product_sku_resolve_for_order` 返回的 SKU 价格。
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

### 6.1 对外公开只读端点（小程序等外部程序）

免会话，守卫仅 `publicGuards`（限流 60 次/分钟 + 固定单租户），返回上架商品的场景配置；对应 RPC 为 `scene_public_products`、`scene_public_resolve`。

| 端点 | 入参 | 返回 |
| --- | --- | --- |
| `/scene/public/products/list` | `{ sceneId }` | 场景商品列表（场景价、推荐位、库存、已售、封面） |
| `/scene/public/products/resolve` | `{ sceneId, spuId }` | 场景价快照；无配置返回 `item: null`，消费端回退 SKU 价 |

## 7. 关键时序

```text
运营配置场景商品 → POST /scene/products/upsert → scene_product_upsert（校验商品存在与唯一性）
顾客下单（带 sceneId）→ order_create → 读取 scene_products.price 重算金额 → 扣减商品库存
```

---

## 8. 权限、租户与安全设计说明

- 守卫链：来源 CIDR、JSON 内容类型、令牌桶限流、会话 `ScenePermission.READ/UPDATE`、固定单租户回填。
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

## 12. 参考来源

- `e:/Revisions/shop.dev/backend/prisma/schema.prisma`（`SceneList`、`SceneProduct`、`SceneVisitLog`）
- `e:/Projects/webian-merchant-cloudbase/docs/03-功能模块设计/4.5-场景值分销模块详细设计.md`、`4.9-收款接龙模块详细设计.md`
- 本模块源码：`modules/scene/`、`cloudfunctions/scene/`
