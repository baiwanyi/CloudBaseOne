-- ============================================================================
-- 0013_credit_menu_seed：积分计费模块默认后台菜单种子。
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段存 postmeta；权限码 credit:read。
-- 幂等：posts 与 postmeta 均采用冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    (1, 'menu', '/credit/billing', '积分计费', 'published', 'public', NOW())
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
        ('/credit/billing', 'permission', 'credit:read')
        , ('/credit/billing', 'icon', 'CreditCard')
        , ('/credit/billing', 'groupKey', 'credit')
        , ('/credit/billing', 'groupTitle', '积分')
        , ('/credit/billing', 'groupOrder', '52')
        , ('/credit/billing', 'order', '10')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE m.tenant_id = 1 AND p.tenant_id = 1 AND p.post_type = 'menu'
  AND m.post_id = p.id AND m.meta_key = v.meta_key;

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 1, p.id, v.meta_key, v.meta_value
FROM cbos.posts AS p
JOIN (
    VALUES
        ('/credit/billing', 'permission', 'credit:read')
        , ('/credit/billing', 'icon', 'CreditCard')
        , ('/credit/billing', 'groupKey', 'credit')
        , ('/credit/billing', 'groupTitle', '积分')
        , ('/credit/billing', 'groupOrder', '52')
        , ('/credit/billing', 'order', '10')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE p.tenant_id = 1 AND p.post_type = 'menu';
