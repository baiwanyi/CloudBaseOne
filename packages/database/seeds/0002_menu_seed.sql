-- ============================================================================
-- 0002_menu_seed：默认后台菜单种子。
--
-- 约定：菜单统一存 cbos.posts(post_type='menu')，路径存 slug，展示字段存 postmeta。
-- 幂等：posts 与 postmeta 均采用冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    ('default', 'menu', '/', '仪表盘', 'published', 'public', NOW()),
    ('default', 'menu', '/options', '系统配置', 'published', 'public', NOW()),
    ('default', 'menu', '/logs', '日志审计', 'published', 'public', NOW()),
    ('default', 'menu', '/content/posts', '文章', 'published', 'public', NOW()),
    ('default', 'menu', '/content/pages', '页面', 'published', 'public', NOW()),
    ('default', 'menu', '/content/categories', '分类管理', 'published', 'public', NOW()),
    ('default', 'menu', '/content/tags', '标签管理', 'published', 'public', NOW()),
    ('default', 'menu', '/media', '媒体库', 'published', 'public', NOW()),
    ('default', 'menu', '/content/sites', '静态站点', 'published', 'public', NOW()),
    ('default', 'menu', '/users', '用户管理', 'published', 'public', NOW()),
    ('default', 'menu', '/roles', '角色权限', 'published', 'public', NOW())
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
        ('/', 'permission', ''),
        ('/', 'icon', 'LayoutDashboard'),
        ('/', 'groupKey', 'overview'),
        ('/', 'groupTitle', '概览'),
        ('/', 'groupOrder', '10'),
        ('/', 'order', '10'),
        ('/options', 'permission', 'options:read'),
        ('/options', 'icon', 'Settings'),
        ('/options', 'groupKey', 'system'),
        ('/options', 'groupTitle', '系统'),
        ('/options', 'groupOrder', '40'),
        ('/options', 'order', '10'),
        ('/logs', 'permission', 'log:read'),
        ('/logs', 'icon', 'ScrollText'),
        ('/logs', 'groupKey', 'system'),
        ('/logs', 'groupTitle', '系统'),
        ('/logs', 'groupOrder', '40'),
        ('/logs', 'order', '20'),
        ('/content/posts', 'permission', 'content:read'),
        ('/content/posts', 'icon', 'FileText'),
        ('/content/posts', 'groupKey', 'content'),
        ('/content/posts', 'groupTitle', '内容管理'),
        ('/content/posts', 'groupOrder', '30'),
        ('/content/posts', 'order', '10'),
        ('/content/pages', 'permission', 'content:read'),
        ('/content/pages', 'icon', 'File'),
        ('/content/pages', 'groupKey', 'content'),
        ('/content/pages', 'groupTitle', '内容管理'),
        ('/content/pages', 'groupOrder', '30'),
        ('/content/pages', 'order', '20'),
        ('/content/categories', 'permission', 'content:read'),
        ('/content/categories', 'icon', 'ListTree'),
        ('/content/categories', 'groupKey', 'content'),
        ('/content/categories', 'groupTitle', '内容管理'),
        ('/content/categories', 'groupOrder', '30'),
        ('/content/categories', 'order', '40'),
        ('/content/tags', 'permission', 'content:read'),
        ('/content/tags', 'icon', 'Tag'),
        ('/content/tags', 'groupKey', 'content'),
        ('/content/tags', 'groupTitle', '内容管理'),
        ('/content/tags', 'groupOrder', '30'),
        ('/content/tags', 'order', '50'),
        ('/media', 'permission', 'content:read'),
        ('/media', 'icon', 'Image'),
        ('/media', 'groupKey', 'content'),
        ('/media', 'groupTitle', '内容管理'),
        ('/media', 'groupOrder', '30'),
        ('/media', 'order', '30'),
        ('/content/sites', 'permission', 'site:read'),
        ('/content/sites', 'icon', 'Globe'),
        ('/content/sites', 'groupKey', 'content'),
        ('/content/sites', 'groupTitle', '内容管理'),
        ('/content/sites', 'groupOrder', '30'),
        ('/content/sites', 'order', '60'),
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
