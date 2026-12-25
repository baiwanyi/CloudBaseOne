-- ============================================================================
-- 0001_permissions：scene 模块权限码与管理员授权种子。
-- 幂等：ON CONFLICT DO NOTHING 与条件更新可重复执行。
-- ============================================================================

INSERT INTO cbos.permissions (key, name, module) VALUES
    ('scene:read', '查看scene', 'scene'),
    ('scene:update', '编辑scene', 'scene')
ON CONFLICT (key) DO NOTHING;

UPDATE cbos.roles
SET permissions = permissions || '["scene:read","scene:update"]'::jsonb,
    updated_at = NOW()
WHERE key = 'admin'
  AND NOT (permissions @> '["scene:read"]'::jsonb);
