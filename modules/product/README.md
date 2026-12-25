# 商品主数据模块（product）

| 元数据 | 值 |
| --- | --- |
| 状态 | 已实施 |
| 版本 | 1.0.0 |
| 日期 | 2026-12-25 |
| 适用范围 | `modules/product/`、`cloudfunctions/product/`、`modules/product/database/` |
| 模块名 | `product`（与 `module.ts` 的 `defineModule.name` 及 `cloudbaseone.config.ts` 启停名一致） |
| 权限码 | `product:read`、`product:update`（定义于 `product.contracts.ts`） |
| 事实来源 | 以当前代码实际实现为准；文档与代码冲突时以代码为准并同步修订文档 |

> 目录规划与归属约束见 [`docs/guide-custom-module.md`](../../docs/guide-custom-module.md) §3.1、§4.8；模块契约、服务、数据库脚本与云函数均自包含在本模块及同名云函数目录，不向 `packages/contracts/`、`packages/database/` 追加业务文件。

---

## 1. 模块定位与边界

### 1.1 职责

管理商品主数据及运营附属资料：SPU、SKU、分类树、品牌、属性分组/定义/预设值、分类属性绑定、库存与流水、SKU 规格模板、售后说明模板、商品价格日志。商品详情以 Markdown 原文存储，图片经媒体选择器选取长期 CDN 链接。

### 1.2 用户与场景

| 角色 | 场景 |
| --- | --- |
| 具备 `product:read` 的会话 | 浏览商品、分类、品牌、属性、库存、模板与价格日志 |
| 具备 `product:update` 的会话 | 建档、编辑、上下架、克隆、删除、库存调整与模板维护 |

### 1.3 非目标

- 不承载订单状态机、代理商主体、场景定价与支付资金逻辑（分别归属 `order`、`agent`、`scene`、`payment` 模块）。
- 不自建文件提供者（COS/OSS）或富文本编辑器副本，复用 `@apps/hooks` 的 `useMediaPicker` 与 `packages/blocks/MarkdownEditor`。
- 不做秒杀活动库存与跨租户商品共享。

### 1.4 依赖模块

无业务上游依赖。下游调用方：`order`（经 `product_sku_resolve_for_order`、`product_stock_deduct`、`product_stock_rollback`）、`scene` / `agent`（只读读取商品与分类/品牌选项）、`payment`（经 `order_get` 间接依赖）。

---

## 2. 用户故事

1. 运营人员维护分类树与品牌，为分类绑定属性定义，并在商品编辑页按分类填写属性值。
2. 运营人员创建带规格组合的商品，套用或保存 SKU 规格模板，单事务保存 SPU、SKU、属性值与售后模板关联。
3. 运营人员为单规格商品直接填写售价与库存，由后端创建 `spec_name='默认'` 的 SKU。
4. 仓库人员按 SKU ID 或商品编码查询库存，执行入库、手动调整，查看库存流水。
5. 运营人员上下架、克隆或软删除商品；上下架与软删除级联同步 SKU 状态。
6. 财务与运营按商品或全量查询价格变更日志，追踪操作人与时间。

---

## 3. 功能清单与优先级

| 功能 | 落点 | 优先级 | 验收标准 |
| --- | --- | --- | --- |
| 商品列表与筛选 | `/product/products` | P0 | 支持关键词、分类、品牌、状态筛选与分页；筛选变更重置页码 |
| 商品编辑与单事务保存 | `ProductEditor.tsx` → `POST /products/upsert` | P0 | 一次调用 `product_save_full`，SPU/SKU/属性/售后模板/价格日志原子提交 |
| 规格组合与 SKU 矩阵 | `ProductSkuCard.tsx`、`utils.ts` | P0 | 笛卡尔积生成，按规范化 `specValue` 保留既有 ID、价格与库存 |
| 分类树与属性绑定 | `/product/categories` | P0 | 树形缩进展示；拒绝循环父分类、存在子分类或关联商品时拒绝删除 |
| 品牌与属性管理 | `/product/brands`、`/product/attributes` | P0 | 重名冲突 409；被商品引用的属性或预设值禁止删除 |
| 库存查询与出入库 | `/product/stock` | P0 | 按 SKU ID 或编码查询；CAS 扣减与幂等回滚，流水与库存同事务 |
| SKU 规格模板 | `/product/sku-templates`、商品编辑卡片 | P1 | 保存规格组并套用，模板名租户内唯一 |
| 售后说明模板 | `/product/aftersale-templates` | P1 | Markdown 富文本编辑与媒体库插图；商品可关联模板 |
| 价格日志 | `/product/price-logs` | P1 | 按商品筛选或全量分页查询建议售价变更记录 |

---

## 4. 关键业务规则与状态机

### 4.1 SPU 与 SKU 状态

| 状态 | 值 | 说明 |
| --- | --- | --- |
| 上架 | `1` | 商品可售；状态切换级联同步名下 SKU |
| 下架 | `0` | 商品与 SKU 同步下架；克隆商品默认下架 |
| 已删除 | `-1` | 软删除；列表默认排除，SKU 同步下架，不物理删除 |

### 4.2 单事务保存

`product_save_full(p_tenant_id, p_operator, p_payload, p_skus, p_attributes)` 在单个数据库函数调用中依次执行 `product_upsert`、`product_aftersale_template` 关联校验与更新、`product_sku_batch_replace`、`product_spu_attribute_set`；任一步失败时通过 `EXCEPTION` 块整体回滚并返回 `{ok:false, code, message}`，云函数归一为 400/404/409。

### 4.3 价格与库存

- 建议售价以两位小数字符串传输，`product_upsert` 对比旧值写入 `product_price_logs`。
- SKU 编码在租户内唯一，空编码归一为 `NULL`；批次内重复编码返回 `CONFLICT`。
- `product_sku_batch_replace` 按 `id` 保留既有 SKU 以维持库存流水关联，删除未出现在输入中的旧 SKU；库存变更写入 `type=4` 调整流水。
- `product_stock_deduct` 以 `ref_id` 唯一键实现幂等，行锁 + 余额检查防止超卖；`product_stock_rollback` 按 `ref_id` 逐条回补并拒绝重复回滚。

### 4.4 图片与富文本

商品详情与售后模板正文以 Markdown 原文存储，图片 URL 仅接受 `http/https`，插图经 `useMediaPicker` 获取长期 CDN 地址；编辑区复用 `MarkdownEditorField`（`path` 按实例唯一）。

---

## 5. 数据模型

全部表位于 `cbos` schema，启用并强制 `tenant_id` 行级安全（RLS）。

| 表 | 职责 |
| --- | --- |
| `product_categories`、`product_brands` | 分类树与品牌 |
| `product_attribute_groups`、`product_attributes`、`product_attribute_values`、`product_category_attributes` | 属性分组、定义、预设值与分类绑定 |
| `products`、`product_skus`、`product_spu_attributes` | SPU、SKU 与 SPU 属性值 |
| `product_stock_logs`、`product_price_logs` | 库存流水与价格变更日志 |
| `product_sku_templates`、`product_aftersale_templates` | 规格模板与售后说明模板 |

DDL 见 `database/schema/0007_product_domain.sql`、`0009_product_extensions.sql`；增量迁移见 `database/migrations/0018`~`0022`；权限与菜单种子见 `database/seeds/0001_permissions.sql`、`0003_product_menu_seed.sql`。

---

## 6. 端点契约

云函数 `cloudfunctions/product/`（HTTP 路径 `/product`），全部为 `POST`，路径前缀 `/product`，响应 V4 四字段包络 `{ requestId, code?, message?, result? }`。常量见 `product.contracts.ts` 的 `ProductEndpoint`。

| 分组 | 端点（相对 `/product`） | 权限 |
| --- | --- | --- |
| 分类 | `/categories/list`、`/categories/upsert`、`/categories/delete` | 读 `product:read` / 写 `product:update` |
| 品牌 | `/brands/list`、`/brands/active`、`/brands/upsert`、`/brands/delete` | 同上 |
| 属性 | `/attribute-groups/*`、`/attributes/*`、`/attribute-values/*`、`/category-attributes/*` | 同上 |
| 商品 | `/products/list`、`/products/get`、`/products/upsert`、`/products/delete`、`/products/status`、`/products/clone`、`/products/price-logs`、`/products/attributes/set`、`/products/aftersale/get` | 同上 |
| 规格/售后模板 | `/sku-templates/*`、`/aftersale-templates/*` | 同上 |
| 库存 | `/stock/lookup`、`/stock/logs`、`/stock/in`、`/stock/adjust`、`/stock/deduct`、`/stock/rollback` | 同上 |

共 39 条端点。请求体经 `routes/fields.ts` 的 zod schema 校验，首个非法字段归一为 400 `PARAMS_INVALID`。

---

### 6.1 对外公开只读端点（小程序等外部程序）

免会话，守卫仅 `publicGuards`（限流 60 次/分钟 + 固定单租户），全部 `POST` JSON，响应 V4 包络；状态过滤与字段白名单在 `product_public_*` RPC 强制，仅返回 `status=1` 的上架/启用数据。

| 端点 | 返回 | 约束 |
| --- | --- | --- |
| `/product/public/categories` | 启用分类树 | 不含停用分类 |
| `/product/public/brands` | 启用品牌 | 不含停用品牌 |
| `/product/public/products/list` | 上架商品分页列表 | 支持分类/品牌/关键词；不含详情与内部字段 |
| `/product/public/products/detail` | 上架商品详情 | 含上架 SKU、属性与启用售后模板；下架返回 404 |
| `/product/public/attributes` | 启用属性与预设值 | 仅启用分组与预设值 |

消费端可直接经网关 `https://<env>.service.tcloudbase.com/product/public/...` 调用，无需管理会话或密钥。

## 7. 关键时序

```text
编辑保存 → 前端校验标题/规格/编码 → POST /product/products/upsert
  → 守卫链（来源 → JSON → 限流 → 会话 product:update → 租户）
  → product_save_full（同一 PG 函数调用事务）
  → 返回 { id } → 前端 invalidate ['product-products'] 并退出编辑态
```

下单联动由 `order` 模块发起：`order_create` → `product_sku_resolve_for_order` / `product_stock_deduct`；取消或退款时 `order_transition` → `product_stock_rollback`。

---

## 8. 权限、租户与安全设计说明

- **机制**：会话 Cookie `wbo_sid` + CSRF Token + 权限码守卫；固定服务端单租户 `FIXED_TENANT_ID`，忽略客户端 `tenantId`。
- **实现**：`routes/shared.ts` 的 `readGuards` / `writeGuards` 装配来源 CIDR、JSON 内容类型、限流、会话权限与租户守卫；RDB 显式 `GATEWAY` 接入模式；所有 SQL 参数化调用 `public` 下 `SECURITY DEFINER` RPC，撤销 `PUBLIC` 并仅授予 `service_role`。
- **安全边界**：生产错误只回固定文案不回显堆栈；图片 URL 仅允许 `http/https`；`eslint-disable` 与双重断言禁用；敏感字段不在前端硬编码。

---

## 9. 异常、边界与降级

| 场景 | 处理 |
| --- | --- |
| SKU 编码或模板名重复 | 409 `CONFLICT` |
| 分类循环父级、被引用属性/品牌/分类删除 | 400 `VALIDATION` |
| 库存不足 / 重复回滚 | 400 `VALIDATION`，库存账实一致 |
| 单事务保存中途失败 | 整体回滚，返回明确业务错误码 |
| 查询结果为空 | 返回空数组或 404 `NOT_FOUND`，不回显数据库错误 |

---

## 10. 成功指标

- 商品保存、上下架、库存调整在页面操作后缓存失效并反映最新值。
- 重复扣减与重复回滚不产生重复流水；库存不为负。
- `pnpm run lint` / `typecheck` / `test` / `build` / `cloudbase:build` / `cloudbase:verify` 通过。

---

## 11. 开放问题

- 商品详情图片与媒体库 `upload_relations` 的文件引用同步尚未建立（当前仅保存 URL）。
- 商品评价、审核词与风控告警未纳入本模块。

---

## 12. 参考来源

- `e:/Revisions/shop.wxamp/cloudbase/cloudfunctions/{spu,sku,stock,categories,brands,attributes,sku/template,aftersale-templates}/`
- `e:/Projects/webian-merchant-cloudbase/docs/03-功能模块设计/4.1-商品管理模块详细设计.md`
- 本模块源码：`modules/product/`、`cloudfunctions/product/`
