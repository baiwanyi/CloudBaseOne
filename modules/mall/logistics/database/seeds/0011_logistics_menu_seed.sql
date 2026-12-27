-- ============================================================================
-- 0011_logistics_menu_seed：物流模块默认后台菜单种子。
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段存 postmeta；权限码 logistics:read。
-- 幂等：posts 与 postmeta 均采用冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    (1, 'menu', '/logistics/accounts', '物流账号', 'published', 'public', NOW()),
    (1, 'menu', '/logistics/deliveries', '运单管理', 'published', 'public', NOW()),
    (1, 'menu', '/logistics/print-records', '打印记录', 'published', 'public', NOW())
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
        ('/logistics/accounts', 'permission', 'logistics:read')
        , ('/logistics/accounts', 'icon', 'ShieldCheck')
        , ('/logistics/accounts', 'groupKey', 'logistics')
        , ('/logistics/accounts', 'groupTitle', '物流')
        , ('/logistics/accounts', 'groupOrder', '47')
        , ('/logistics/accounts', 'order', '10')
        , ('/logistics/deliveries', 'permission', 'logistics:read')
        , ('/logistics/deliveries', 'icon', 'Package')
        , ('/logistics/deliveries', 'groupKey', 'logistics')
        , ('/logistics/deliveries', 'groupTitle', '物流')
        , ('/logistics/deliveries', 'groupOrder', '47')
        , ('/logistics/deliveries', 'order', '20')
        , ('/logistics/print-records', 'permission', 'logistics:read')
        , ('/logistics/print-records', 'icon', 'History')
        , ('/logistics/print-records', 'groupKey', 'logistics')
        , ('/logistics/print-records', 'groupTitle', '物流')
        , ('/logistics/print-records', 'groupOrder', '47')
        , ('/logistics/print-records', 'order', '30')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE m.tenant_id = 1 AND p.tenant_id = 1 AND p.post_type = 'menu'
  AND m.post_id = p.id AND m.meta_key = v.meta_key;

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 1, p.id, v.meta_key, v.meta_value
FROM cbos.posts AS p
JOIN (
    VALUES
        ('/logistics/accounts', 'permission', 'logistics:read')
        , ('/logistics/accounts', 'icon', 'ShieldCheck')
        , ('/logistics/accounts', 'groupKey', 'logistics')
        , ('/logistics/accounts', 'groupTitle', '物流')
        , ('/logistics/accounts', 'groupOrder', '47')
        , ('/logistics/accounts', 'order', '10')
        , ('/logistics/deliveries', 'permission', 'logistics:read')
        , ('/logistics/deliveries', 'icon', 'Package')
        , ('/logistics/deliveries', 'groupKey', 'logistics')
        , ('/logistics/deliveries', 'groupTitle', '物流')
        , ('/logistics/deliveries', 'groupOrder', '47')
        , ('/logistics/deliveries', 'order', '20')
        , ('/logistics/print-records', 'permission', 'logistics:read')
        , ('/logistics/print-records', 'icon', 'History')
        , ('/logistics/print-records', 'groupKey', 'logistics')
        , ('/logistics/print-records', 'groupTitle', '物流')
        , ('/logistics/print-records', 'groupOrder', '47')
        , ('/logistics/print-records', 'order', '30')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE p.tenant_id = 1 AND p.post_type = 'menu';
