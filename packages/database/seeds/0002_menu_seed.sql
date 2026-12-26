-- ============================================================================
-- 0002_menu_seed：默认后台菜单种子。
--
-- 约定：菜单统一存 cbos.posts(post_type='menu')，路径存 slug，展示字段存 postmeta。
-- 幂等：posts 与 postmeta 均采用冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    (1, 'menu', '/', '仪表盘', 'published', 'public', NOW()),
    (1, 'menu', '/options', '系统配置', 'published', 'public', NOW()),
    (1, 'menu', '/logs', '日志审计', 'published', 'public', NOW()),
    (1, 'menu', '/snapshots', '数据快照', 'published', 'public', NOW()),
    (1, 'menu', '/content/posts', '文章', 'published', 'public', NOW()),
    (1, 'menu', '/content/pages', '页面', 'published', 'public', NOW()),
    (1, 'menu', '/content/categories', '分类管理', 'published', 'public', NOW()),
    (1, 'menu', '/content/tags', '标签管理', 'published', 'public', NOW()),
    (1, 'menu', '/content/sites', '静态站点', 'published', 'public', NOW()),
    (1, 'menu', '/users', '用户管理', 'published', 'public', NOW()),
    (1, 'menu', '/roles', '角色权限', 'published', 'public', NOW())
ON CONFLICT (tenant_id, post_type, slug) DO UPDATE
    SET title = EXCLUDED.title,
        status = 'published',
        visibility = 'public',
        published_at = COALESCE(cbos.posts.published_at, NOW()),
        updated_at = NOW();

DELETE FROM cbos.postmeta AS m
USING cbos.posts AS p
JOIN (
    VALUES
        ('/', 'permission', '')
        , ('/', 'icon', 'LayoutDashboard')
        , ('/', 'groupKey', 'overview')
        , ('/', 'groupTitle', '概览')
        , ('/', 'groupOrder', '10')
        , ('/', 'order', '10')
        , ('/options', 'permission', 'config:manage')
        , ('/options', 'icon', 'Settings')
        , ('/options', 'groupKey', 'system')
        , ('/options', 'groupTitle', '系统')
        , ('/options', 'groupOrder', '40')
        , ('/options', 'order', '10')
        , ('/logs', 'permission', 'system:log')
        , ('/logs', 'icon', 'ScrollText')
        , ('/logs', 'groupKey', 'system')
        , ('/logs', 'groupTitle', '系统')
        , ('/logs', 'groupOrder', '40')
        , ('/logs', 'order', '20')
        , ('/snapshots', 'permission', 'snapshot:manage')
        , ('/snapshots', 'icon', 'Database')
        , ('/snapshots', 'groupKey', 'system')
        , ('/snapshots', 'groupTitle', '系统')
        , ('/snapshots', 'groupOrder', '40')
        , ('/snapshots', 'order', '25')
        , ('/content/posts', 'permission', 'content:read')
        , ('/content/posts', 'icon', 'FileText')
        , ('/content/posts', 'groupKey', 'content')
        , ('/content/posts', 'groupTitle', '内容管理')
        , ('/content/posts', 'groupOrder', '30')
        , ('/content/posts', 'order', '10')
        , ('/content/pages', 'permission', 'content:read')
        , ('/content/pages', 'icon', 'File')
        , ('/content/pages', 'groupKey', 'content')
        , ('/content/pages', 'groupTitle', '内容管理')
        , ('/content/pages', 'groupOrder', '30')
        , ('/content/pages', 'order', '20')
        , ('/content/categories', 'permission', 'content:read')
        , ('/content/categories', 'icon', 'ListTree')
        , ('/content/categories', 'groupKey', 'content')
        , ('/content/categories', 'groupTitle', '内容管理')
        , ('/content/categories', 'groupOrder', '30')
        , ('/content/categories', 'order', '40')
        , ('/content/tags', 'permission', 'content:read')
        , ('/content/tags', 'icon', 'Tag')
        , ('/content/tags', 'groupKey', 'content')
        , ('/content/tags', 'groupTitle', '内容管理')
        , ('/content/tags', 'groupOrder', '30')
        , ('/content/tags', 'order', '50')
        , ('/content/sites', 'permission', 'site:read')
        , ('/content/sites', 'icon', 'Globe')
        , ('/content/sites', 'groupKey', 'content')
        , ('/content/sites', 'groupTitle', '内容管理')
        , ('/content/sites', 'groupOrder', '30')
        , ('/content/sites', 'order', '60')
        , ('/users', 'permission', 'system:user')
        , ('/users', 'icon', 'Users')
        , ('/users', 'groupKey', 'system')
        , ('/users', 'groupTitle', '系统')
        , ('/users', 'groupOrder', '40')
        , ('/users', 'order', '30')
        , ('/roles', 'permission', 'system:role')
        , ('/roles', 'icon', 'ShieldCheck')
        , ('/roles', 'groupKey', 'system')
        , ('/roles', 'groupTitle', '系统')
        , ('/roles', 'groupOrder', '40')
        , ('/roles', 'order', '40')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE m.tenant_id = 1 AND p.tenant_id = 1 AND p.post_type = 'menu'
  AND m.post_id = p.id AND m.meta_key = v.meta_key;

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 1, p.id, v.meta_key, v.meta_value
FROM cbos.posts AS p
JOIN (
    VALUES
        ('/', 'permission', '')
        , ('/', 'icon', 'LayoutDashboard')
        , ('/', 'groupKey', 'overview')
        , ('/', 'groupTitle', '概览')
        , ('/', 'groupOrder', '10')
        , ('/', 'order', '10')
        , ('/options', 'permission', 'config:manage')
        , ('/options', 'icon', 'Settings')
        , ('/options', 'groupKey', 'system')
        , ('/options', 'groupTitle', '系统')
        , ('/options', 'groupOrder', '40')
        , ('/options', 'order', '10')
        , ('/logs', 'permission', 'system:log')
        , ('/logs', 'icon', 'ScrollText')
        , ('/logs', 'groupKey', 'system')
        , ('/logs', 'groupTitle', '系统')
        , ('/logs', 'groupOrder', '40')
        , ('/logs', 'order', '20')
        , ('/snapshots', 'permission', 'snapshot:manage')
        , ('/snapshots', 'icon', 'Database')
        , ('/snapshots', 'groupKey', 'system')
        , ('/snapshots', 'groupTitle', '系统')
        , ('/snapshots', 'groupOrder', '40')
        , ('/snapshots', 'order', '25')
        , ('/content/posts', 'permission', 'content:read')
        , ('/content/posts', 'icon', 'FileText')
        , ('/content/posts', 'groupKey', 'content')
        , ('/content/posts', 'groupTitle', '内容管理')
        , ('/content/posts', 'groupOrder', '30')
        , ('/content/posts', 'order', '10')
        , ('/content/pages', 'permission', 'content:read')
        , ('/content/pages', 'icon', 'File')
        , ('/content/pages', 'groupKey', 'content')
        , ('/content/pages', 'groupTitle', '内容管理')
        , ('/content/pages', 'groupOrder', '30')
        , ('/content/pages', 'order', '20')
        , ('/content/categories', 'permission', 'content:read')
        , ('/content/categories', 'icon', 'ListTree')
        , ('/content/categories', 'groupKey', 'content')
        , ('/content/categories', 'groupTitle', '内容管理')
        , ('/content/categories', 'groupOrder', '30')
        , ('/content/categories', 'order', '40')
        , ('/content/tags', 'permission', 'content:read')
        , ('/content/tags', 'icon', 'Tag')
        , ('/content/tags', 'groupKey', 'content')
        , ('/content/tags', 'groupTitle', '内容管理')
        , ('/content/tags', 'groupOrder', '30')
        , ('/content/tags', 'order', '50')
        , ('/content/sites', 'permission', 'site:read')
        , ('/content/sites', 'icon', 'Globe')
        , ('/content/sites', 'groupKey', 'content')
        , ('/content/sites', 'groupTitle', '内容管理')
        , ('/content/sites', 'groupOrder', '30')
        , ('/content/sites', 'order', '60')
        , ('/users', 'permission', 'system:user')
        , ('/users', 'icon', 'Users')
        , ('/users', 'groupKey', 'system')
        , ('/users', 'groupTitle', '系统')
        , ('/users', 'groupOrder', '40')
        , ('/users', 'order', '30')
        , ('/roles', 'permission', 'system:role')
        , ('/roles', 'icon', 'ShieldCheck')
        , ('/roles', 'groupKey', 'system')
        , ('/roles', 'groupTitle', '系统')
        , ('/roles', 'groupOrder', '40')
        , ('/roles', 'order', '40')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE p.tenant_id = 1 AND p.post_type = 'menu';
