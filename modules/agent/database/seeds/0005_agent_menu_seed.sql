-- ============================================================================
-- 0005_agent_menu_seed：代理商体系模块默认后台菜单种子。
--
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段存 postmeta；权限码 agent:read。
-- 幂等：posts 与 postmeta 均采用冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    ('default', 'menu', '/agent/scopes', '代理商商品范围', 'published', 'public', NOW())
ON CONFLICT (tenant_id, post_type, slug) DO UPDATE
    SET title = EXCLUDED.title,
        status = 'published',
        visibility = 'public',
        published_at = COALESCE(cbos.posts.published_at, NOW()),
        updated_at = NOW();

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 'default', p.id, meta.meta_key, meta.meta_value
FROM cbos.posts AS p
CROSS JOIN (
    VALUES
        ('/agent/scopes', 'permission', 'agent:read'),
        ('/agent/scopes', 'icon', 'UsersGroup'),
        ('/agent/scopes', 'groupKey', 'agent'),
        ('/agent/scopes', 'groupTitle', '代理商'),
        ('/agent/scopes', 'groupOrder', '40'),
        ('/agent/scopes', 'order', '10')
) AS meta(slug, meta_key, meta_value)
WHERE p.tenant_id = 'default' AND p.post_type = 'menu' AND p.slug = meta.slug
ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
    SET meta_value = EXCLUDED.meta_value;
