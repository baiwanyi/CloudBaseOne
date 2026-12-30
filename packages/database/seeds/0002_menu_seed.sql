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
    (1, 'menu', '/monitor', '网关监控', 'published', 'public', NOW()),
    (1, 'menu', '/posts', '文章', 'published', 'public', NOW()),
    (1, 'menu', '/pages', '页面', 'published', 'public', NOW()),
    (1, 'menu', '/categories', '分类管理', 'published', 'public', NOW()),
    (1, 'menu', '/tags', '标签管理', 'published', 'public', NOW()),
    (1, 'menu', '/sites', '静态站点', 'published', 'public', NOW()),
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
        , ('/monitor', 'permission', 'system:log')
        , ('/monitor', 'icon', 'Activity')
        , ('/monitor', 'groupKey', 'system')
        , ('/monitor', 'groupTitle', '系统')
        , ('/monitor', 'groupOrder', '40')
        , ('/monitor', 'order', '30')
        , ('/posts', 'permission', 'content:read')
        , ('/posts', 'icon', 'FileText')
        , ('/posts', 'groupKey', 'content')
        , ('/posts', 'groupTitle', '内容管理')
        , ('/posts', 'groupOrder', '30')
        , ('/posts', 'order', '10')
        , ('/pages', 'permission', 'content:read')
        , ('/pages', 'icon', 'File')
        , ('/pages', 'groupKey', 'content')
        , ('/pages', 'groupTitle', '内容管理')
        , ('/pages', 'groupOrder', '30')
        , ('/pages', 'order', '20')
        , ('/categories', 'permission', 'content:read')
        , ('/categories', 'icon', 'ListTree')
        , ('/categories', 'groupKey', 'content')
        , ('/categories', 'groupTitle', '内容管理')
        , ('/categories', 'groupOrder', '30')
        , ('/categories', 'order', '40')
        , ('/tags', 'permission', 'content:read')
        , ('/tags', 'icon', 'Tag')
        , ('/tags', 'groupKey', 'content')
        , ('/tags', 'groupTitle', '内容管理')
        , ('/tags', 'groupOrder', '30')
        , ('/tags', 'order', '50')
        , ('/sites', 'permission', 'site:read')
        , ('/sites', 'icon', 'Globe')
        , ('/sites', 'groupKey', 'content')
        , ('/sites', 'groupTitle', '内容管理')
        , ('/sites', 'groupOrder', '30')
        , ('/sites', 'order', '60')
        , ('/users', 'permission', 'system:user')
        , ('/users', 'icon', 'Users')
        , ('/users', 'groupKey', 'users')
        , ('/users', 'groupTitle', '用户')
        , ('/users', 'groupOrder', '50')
        , ('/users', 'order', '30')
        , ('/roles', 'permission', 'system:role')
        , ('/roles', 'icon', 'ShieldCheck')
        , ('/roles', 'groupKey', 'users')
        , ('/roles', 'groupTitle', '用户')
        , ('/roles', 'groupOrder', '50')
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
        , ('/monitor', 'permission', 'system:log')
        , ('/monitor', 'icon', 'Activity')
        , ('/monitor', 'groupKey', 'system')
        , ('/monitor', 'groupTitle', '系统')
        , ('/monitor', 'groupOrder', '40')
        , ('/monitor', 'order', '30')
        , ('/posts', 'permission', 'content:read')
        , ('/posts', 'icon', 'FileText')
        , ('/posts', 'groupKey', 'content')
        , ('/posts', 'groupTitle', '内容管理')
        , ('/posts', 'groupOrder', '30')
        , ('/posts', 'order', '10')
        , ('/pages', 'permission', 'content:read')
        , ('/pages', 'icon', 'File')
        , ('/pages', 'groupKey', 'content')
        , ('/pages', 'groupTitle', '内容管理')
        , ('/pages', 'groupOrder', '30')
        , ('/pages', 'order', '20')
        , ('/categories', 'permission', 'content:read')
        , ('/categories', 'icon', 'ListTree')
        , ('/categories', 'groupKey', 'content')
        , ('/categories', 'groupTitle', '内容管理')
        , ('/categories', 'groupOrder', '30')
        , ('/categories', 'order', '40')
        , ('/tags', 'permission', 'content:read')
        , ('/tags', 'icon', 'Tag')
        , ('/tags', 'groupKey', 'content')
        , ('/tags', 'groupTitle', '内容管理')
        , ('/tags', 'groupOrder', '30')
        , ('/tags', 'order', '50')
        , ('/sites', 'permission', 'site:read')
        , ('/sites', 'icon', 'Globe')
        , ('/sites', 'groupKey', 'content')
        , ('/sites', 'groupTitle', '内容管理')
        , ('/sites', 'groupOrder', '30')
        , ('/sites', 'order', '60')
        , ('/users', 'permission', 'system:user')
        , ('/users', 'icon', 'Users')
        , ('/users', 'groupKey', 'users')
        , ('/users', 'groupTitle', '用户')
        , ('/users', 'groupOrder', '50')
        , ('/users', 'order', '30')
        , ('/roles', 'permission', 'system:role')
        , ('/roles', 'icon', 'ShieldCheck')
        , ('/roles', 'groupKey', 'users')
        , ('/roles', 'groupTitle', '用户')
        , ('/roles', 'groupOrder', '50')
        , ('/roles', 'order', '40')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE p.tenant_id = 1 AND p.post_type = 'menu';
