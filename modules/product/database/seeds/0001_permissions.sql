-- ============================================================================
-- 0001_permissions：product 模块权限码与管理员授权种子。
-- 幂等：ON CONFLICT DO NOTHING 与条件更新可重复执行。
-- ============================================================================

INSERT INTO cbos.permissions (key, name, module) VALUES
    ('product:read', '查看product', 'product'),
    ('product:update', '编辑product', 'product')
ON CONFLICT (key) DO NOTHING;

UPDATE cbos.roles
SET permissions = permissions || '["product:read","product:update"]'::jsonb,
    updated_at = NOW()
WHERE key = 'admin'
  AND NOT (permissions @> '["product:read"]'::jsonb);
