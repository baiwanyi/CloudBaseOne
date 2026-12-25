-- ============================================================================
-- 0005_static_sites_permissions：静态站点模块权限码与管理员授权种子。
-- 幂等：ON CONFLICT DO NOTHING 与条件更新可重复执行。
-- ============================================================================

INSERT INTO cbos.permissions (key, name, module) VALUES
    ('site:read', '查看静态站点', 'static_sites'),
    ('site:update', '编辑静态站点', 'static_sites')
ON CONFLICT (key) DO NOTHING;

UPDATE cbos.roles
SET permissions = permissions || '["site:read","site:update"]'::jsonb,
    updated_at = NOW()
WHERE key = 'admin'
  AND NOT (permissions @> '["site:read"]'::jsonb);
