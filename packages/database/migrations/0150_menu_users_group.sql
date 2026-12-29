-- ============================================================================
-- 0150_menu_users_group：把用户管理与角色权限移动到独立的「用户」菜单分组。
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段存 cbos.postmeta。
-- 幂等：按唯一键冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 1, p.id, meta.meta_key, meta.meta_value
FROM cbos.posts AS p
CROSS JOIN (
    VALUES
        ('/users', 'groupKey', 'users'),
        ('/users', 'groupTitle', '用户'),
        ('/users', 'groupOrder', '50'),
        ('/roles', 'groupKey', 'users'),
        ('/roles', 'groupTitle', '用户'),
        ('/roles', 'groupOrder', '50')
) AS meta(slug, meta_key, meta_value)
WHERE p.tenant_id = 1 AND p.post_type = 'menu' AND p.slug = meta.slug
ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
    SET meta_value = EXCLUDED.meta_value;
