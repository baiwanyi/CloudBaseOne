-- ============================================================================
-- 0160_menu_gateway_monitor：在侧边栏「系统」分组新增「网关监控」菜单。
-- 约定：菜单统一存 cbos.posts(post_type='menu')，路径存 slug，展示字段存 postmeta。
-- 幂等：posts 与 postmeta 均按唯一键冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES (1, 'menu', '/monitor', '网关监控', 'published', 'public', NOW())
ON CONFLICT (tenant_id, post_type, slug) DO UPDATE
    SET title = EXCLUDED.title,
        status = 'published',
        visibility = 'public',
        published_at = COALESCE(cbos.posts.published_at, NOW()),
        updated_at = NOW();

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 1, p.id, meta.meta_key, meta.meta_value
FROM cbos.posts AS p
CROSS JOIN (
    VALUES
        ('/monitor', 'permission', 'system:log')
        , ('/monitor', 'icon', 'Activity')
        , ('/monitor', 'groupKey', 'system')
        , ('/monitor', 'groupTitle', '系统')
        , ('/monitor', 'groupOrder', '40')
        , ('/monitor', 'order', '30')
) AS meta(slug, meta_key, meta_value)
WHERE p.tenant_id = 1 AND p.post_type = 'menu' AND p.slug = meta.slug
ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
    SET meta_value = EXCLUDED.meta_value;
