-- ============================================================================
-- 0001_permissions：order 模块权限码与管理员授权种子。
-- 幂等：ON CONFLICT DO NOTHING 与条件更新可重复执行。
-- ============================================================================

INSERT INTO cbos.permissions (key, name, module) VALUES
    ('order:read', '查看order', 'order'),
    ('order:update', '编辑order', 'order')
ON CONFLICT (key) DO NOTHING;

UPDATE cbos.roles
SET permissions = permissions || '["order:read","order:update"]'::jsonb,
    updated_at = NOW()
WHERE key = 'admin'
  AND NOT (permissions @> '["order:read"]'::jsonb);
