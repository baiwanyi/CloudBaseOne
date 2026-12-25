-- ============================================================================
-- menu_split：把原「内容管理」入口拆分为文章、页面与静态站点独立菜单。
-- 约定：菜单统一存 cbos.posts(post_type='menu')，路径存 slug，展示字段存 postmeta。
-- 幂等：按唯一键冲突更新，可重复执行。
-- ============================================================================

DELETE FROM cbos.posts
WHERE tenant_id = 'default' AND post_type = 'menu' AND slug = '/content';

SELECT setval(pg_get_serial_sequence('cbos.posts', 'id'), COALESCE((SELECT MAX(id) FROM cbos.posts), 1), true);

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    ('default', 'menu', '/content/posts', '文章', 'published', 'public', NOW()),
    ('default', 'menu', '/content/pages', '页面', 'published', 'public', NOW()),
    ('default', 'menu', '/content/sites', '静态站点', 'published', 'public', NOW())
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
        ('/content/posts', 'permission', 'content:read'),
        ('/content/posts', 'icon', ''),
        ('/content/posts', 'groupKey', 'content'),
        ('/content/posts', 'groupTitle', '内容管理'),
        ('/content/posts', 'groupOrder', '30'),
        ('/content/posts', 'order', '10'),
        ('/content/pages', 'permission', 'content:read'),
        ('/content/pages', 'icon', ''),
        ('/content/pages', 'groupKey', 'content'),
        ('/content/pages', 'groupTitle', '内容管理'),
        ('/content/pages', 'groupOrder', '30'),
        ('/content/pages', 'order', '20'),
        ('/media', 'order', '30'),
        ('/content/sites', 'permission', 'site:read'),
        ('/content/sites', 'icon', ''),
        ('/content/sites', 'groupKey', 'content'),
        ('/content/sites', 'groupTitle', '内容管理'),
        ('/content/sites', 'groupOrder', '30'),
        ('/content/sites', 'order', '40')
) AS meta(slug, meta_key, meta_value)
WHERE p.tenant_id = 'default' AND p.post_type = 'menu' AND p.slug = meta.slug
ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
    SET meta_value = EXCLUDED.meta_value;
