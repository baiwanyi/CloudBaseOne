-- ============================================================================
-- 0159_menu_flat_routes：后台菜单路径扁平化，去除 /content 前缀。
-- 复用约定：菜单路径存 cbos.posts.slug，权限与分组元数据经 post_id 关联不受影响。
-- 安全：仅更新 tenant_id=1、post_type='menu' 的 5 条内置菜单，限定旧 slug 精确匹配。
-- 幂等：已更新的 slug 不再匹配旧值，可重复执行。
-- ============================================================================

UPDATE cbos.posts AS p
SET slug = v.new_slug, updated_at = NOW()
FROM (
    VALUES
        ('/content/posts', '/posts')
        , ('/content/pages', '/pages')
        , ('/content/categories', '/categories')
        , ('/content/tags', '/tags')
        , ('/content/sites', '/sites')
) AS v(old_slug, new_slug)
WHERE p.tenant_id = 1 AND p.post_type = 'menu' AND p.slug = v.old_slug;
