-- ============================================================================
-- 0002_menu_seed：默认后台菜单种子。
--
-- 约定：菜单统一存 cms.posts(post_type='menu')，路径存 slug，展示字段存 postmeta。
-- 幂等：posts 与 postmeta 均采用冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cms.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    ('default', 'menu', '/', '仪表盘', 'published', 'public', NOW()),
    ('default', 'menu', '/options', '系统配置', 'published', 'public', NOW()),
    ('default', 'menu', '/logs', '日志审计', 'published', 'public', NOW()),
    ('default', 'menu', '/content', '内容管理', 'published', 'public', NOW()),
    ('default', 'menu', '/content/media', '媒体库', 'published', 'public', NOW()),
    ('default', 'menu', '/content/menus', '菜单管理', 'published', 'public', NOW())
ON CONFLICT (tenant_id, post_type, slug) DO UPDATE
    SET title = EXCLUDED.title,
        status = 'published',
        visibility = 'public',
        published_at = COALESCE(cms.posts.published_at, NOW()),
        updated_at = NOW();

INSERT INTO cms.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 'default', p.id, meta.meta_key, meta.meta_value
FROM cms.posts AS p
CROSS JOIN (
    VALUES
        ('/', 'permission', ''),
        ('/', 'icon', ''),
        ('/', 'groupKey', 'overview'),
        ('/', 'groupTitle', '概览'),
        ('/', 'groupOrder', '10'),
        ('/', 'order', '10'),
        ('/options', 'permission', 'options:read'),
        ('/options', 'icon', ''),
        ('/options', 'groupKey', 'system'),
        ('/options', 'groupTitle', '系统'),
        ('/options', 'groupOrder', '20'),
        ('/options', 'order', '10'),
        ('/logs', 'permission', 'log:read'),
        ('/logs', 'icon', ''),
        ('/logs', 'groupKey', 'system'),
        ('/logs', 'groupTitle', '系统'),
        ('/logs', 'groupOrder', '20'),
        ('/logs', 'order', '20'),
        ('/content', 'permission', 'content:read'),
        ('/content', 'icon', ''),
        ('/content', 'groupKey', 'content'),
        ('/content', 'groupTitle', '内容管理'),
        ('/content', 'groupOrder', '30'),
        ('/content', 'order', '10'),
        ('/content/media', 'permission', 'content:read'),
        ('/content/media', 'icon', ''),
        ('/content/media', 'groupKey', 'content'),
        ('/content/media', 'groupTitle', '内容管理'),
        ('/content/media', 'groupOrder', '30'),
        ('/content/media', 'order', '20'),
        ('/content/menus', 'permission', 'content:update'),
        ('/content/menus', 'icon', ''),
        ('/content/menus', 'groupKey', 'content'),
        ('/content/menus', 'groupTitle', '内容管理'),
        ('/content/menus', 'groupOrder', '30'),
        ('/content/menus', 'order', '30')
) AS meta(slug, meta_key, meta_value)
WHERE p.tenant_id = 'default' AND p.post_type = 'menu' AND p.slug = meta.slug
ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
    SET meta_value = EXCLUDED.meta_value;
