-- ============================================================================
-- 0010_notify_menu_seed：通知模块默认后台菜单种子。
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段存 postmeta；权限码 notify:read。
-- 幂等：posts 与 postmeta 均采用冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    (1, 'menu', '/notify/templates', '通知模板', 'published', 'public', NOW()),
    (1, 'menu', '/notify/records', '通知记录', 'published', 'public', NOW())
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
        ('/notify/templates', 'permission', 'notify:read')
        , ('/notify/templates', 'icon', 'FileText')
        , ('/notify/templates', 'groupKey', 'notify')
        , ('/notify/templates', 'groupTitle', '通知')
        , ('/notify/templates', 'groupOrder', '60')
        , ('/notify/templates', 'order', '10')
        , ('/notify/records', 'permission', 'notify:read')
        , ('/notify/records', 'icon', 'FileCheck')
        , ('/notify/records', 'groupKey', 'notify')
        , ('/notify/records', 'groupTitle', '通知')
        , ('/notify/records', 'groupOrder', '60')
        , ('/notify/records', 'order', '20')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE m.tenant_id = 1 AND p.tenant_id = 1 AND p.post_type = 'menu'
  AND m.post_id = p.id AND m.meta_key = v.meta_key;

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 1, p.id, v.meta_key, v.meta_value
FROM cbos.posts AS p
JOIN (
    VALUES
        ('/notify/templates', 'permission', 'notify:read')
        , ('/notify/templates', 'icon', 'FileText')
        , ('/notify/templates', 'groupKey', 'notify')
        , ('/notify/templates', 'groupTitle', '通知')
        , ('/notify/templates', 'groupOrder', '60')
        , ('/notify/templates', 'order', '10')
        , ('/notify/records', 'permission', 'notify:read')
        , ('/notify/records', 'icon', 'FileCheck')
        , ('/notify/records', 'groupKey', 'notify')
        , ('/notify/records', 'groupTitle', '通知')
        , ('/notify/records', 'groupOrder', '60')
        , ('/notify/records', 'order', '20')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE p.tenant_id = 1 AND p.post_type = 'menu';
