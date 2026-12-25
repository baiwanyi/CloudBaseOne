-- ============================================================================
-- 0001_permissions：支付体系权限码与管理员授权种子。
-- 幂等：ON CONFLICT DO NOTHING 与条件更新可重复执行。
-- ============================================================================

INSERT INTO cbos.permissions (key, name, module) VALUES
    ('payment:read', '查看支付', 'payment'),
    ('payment:update', '操作支付与退款', 'payment')
ON CONFLICT (key) DO NOTHING;

UPDATE cbos.roles
SET permissions = permissions || '["payment:read","payment:update"]'::jsonb,
    updated_at = NOW()
WHERE key = 'admin'
  AND NOT (permissions @> '["payment:read"]'::jsonb);
