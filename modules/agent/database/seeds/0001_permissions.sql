-- ============================================================================
-- 0001_permissions：agent 模块权限码与管理员授权种子。
-- 幂等：ON CONFLICT DO NOTHING 与条件更新可重复执行。
-- ============================================================================

INSERT INTO cbos.permissions (key, name, module) VALUES
    ('agent:read', '查看agent', 'agent'),
    ('agent:update', '编辑agent', 'agent')
ON CONFLICT (key) DO NOTHING;

UPDATE cbos.roles
SET permissions = permissions || '["agent:read","agent:update"]'::jsonb,
    updated_at = NOW()
WHERE key = 'admin'
  AND NOT (permissions @> '["agent:read"]'::jsonb);
