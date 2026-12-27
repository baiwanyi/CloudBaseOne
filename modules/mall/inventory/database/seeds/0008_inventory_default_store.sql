-- ============================================================================
-- 0008_inventory_default_store：为每个租户初始化默认门店（按租户内 code 唯一）
-- 复用约定：与 cbos.store 的 (tenant_id, code) 唯一约束配合；库存/订单未传 storeId 时解析最早启用门店。
-- 幂等：ON CONFLICT (tenant_id, code) DO NOTHING，可重复执行。
-- ============================================================================

INSERT INTO cbos.store (tenant_id, code, name, status)
SELECT t.id, 'DEFAULT', t.name || '默认门店', 1
FROM cbos.tenant AS t
ON CONFLICT (tenant_id, code) DO NOTHING;
