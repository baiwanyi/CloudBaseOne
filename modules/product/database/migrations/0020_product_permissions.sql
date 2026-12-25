-- ============================================================================
-- 0020_product_permissions（增量迁移）：商品域权限码与内置管理员授权。
--
-- 说明：新增 product:read / product:update 两个权限码并写入权限字典；
--       admin 角色在代码层取权限字典全量，这里同步其内联 JSONB 以免展示不一致。
-- 幂等：ON CONFLICT DO NOTHING 与条件更新可重复执行。
-- ============================================================================

INSERT INTO cbos.permissions (key, name, module) VALUES
    ('product:read', '查看商品', 'product'),
    ('product:update', '编辑商品', 'product')
ON CONFLICT (key) DO NOTHING;

UPDATE cbos.roles
SET permissions = permissions || '["product:read","product:update"]'::jsonb,
    updated_at = NOW()
WHERE key = 'admin'
  AND NOT (permissions @> '["product:read","product:update"]'::jsonb);
