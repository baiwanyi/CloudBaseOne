-- ============================================================================
-- 0045_admin_menu：新增用户管理与角色权限默认后台菜单。
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段与权限码存 cbos.postmeta。
-- 幂等：按唯一键冲突更新，可重复执行；执行前校准自增序列，避免主键冲突。
-- ============================================================================

SELECT setval(pg_get_serial_sequence('cbos.posts', 'id'), COALESCE((SELECT MAX(id) FROM cbos.posts), 1), true);

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    ('default', 'menu', '/users', '用户管理', 'published', 'public', NOW()),
    ('default', 'menu', '/roles', '角色权限', 'published', 'public', NOW())
ON CONFLICT (tenant_id, post_type, slug) DO UPDATE
    SET title = EXCLUDED.title,
        status = 'published',
        visibility = 'public',
        published_at = COALESCE(cbos.posts.published_at, NOW()),
        updated_at = NOW();

SELECT setval(pg_get_serial_sequence('cbos.postmeta', 'id'), COALESCE((SELECT MAX(id) FROM cbos.postmeta), 1), true);

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 'default', p.id, meta.meta_key, meta.meta_value
FROM cbos.posts AS p
CROSS JOIN (
    VALUES
        ('/users', 'permission', 'user:read'),
        ('/users', 'icon', 'Users'),
        ('/users', 'groupKey', 'system'),
        ('/users', 'groupTitle', '系统'),
        ('/users', 'groupOrder', '40'),
        ('/users', 'order', '30'),
        ('/roles', 'permission', 'role:read'),
        ('/roles', 'icon', 'ShieldCheck'),
        ('/roles', 'groupKey', 'system'),
        ('/roles', 'groupTitle', '系统'),
        ('/roles', 'groupOrder', '40'),
        ('/roles', 'order', '40')
) AS meta(slug, meta_key, meta_value)
WHERE p.tenant_id = 'default' AND p.post_type = 'menu' AND p.slug = meta.slug
ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
    SET meta_value = EXCLUDED.meta_value;
