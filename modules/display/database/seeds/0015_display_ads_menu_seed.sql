-- ============================================================================
-- 0015_display_ads_menu_seed：外向屏闲时轮播管理菜单种子，归属内容管理分组。
-- 约定：菜单存 cbos.posts(post_type='menu')，展示字段存 postmeta；权限码 content:read。
-- 幂等：posts 冲突更新、postmeta 先删后插，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    (1, 'menu', '/content/display/ads', '外向屏轮播', 'published', 'public', NOW())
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
        ('/content/display/ads', 'permission', 'content:read')
        , ('/content/display/ads', 'icon', 'Clapperboard')
        , ('/content/display/ads', 'groupKey', 'content')
        , ('/content/display/ads', 'groupTitle', '内容管理')
        , ('/content/display/ads', 'groupOrder', '30')
        , ('/content/display/ads', 'order', '50')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE m.tenant_id = 1 AND p.tenant_id = 1 AND p.post_type = 'menu'
  AND m.post_id = p.id AND m.meta_key = v.meta_key;

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 1, p.id, v.meta_key, v.meta_value
FROM cbos.posts AS p
JOIN (
    VALUES
        ('/content/display/ads', 'permission', 'content:read')
        , ('/content/display/ads', 'icon', 'Clapperboard')
        , ('/content/display/ads', 'groupKey', 'content')
        , ('/content/display/ads', 'groupTitle', '内容管理')
        , ('/content/display/ads', 'groupOrder', '30')
        , ('/content/display/ads', 'order', '50')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE p.tenant_id = 1 AND p.post_type = 'menu';
