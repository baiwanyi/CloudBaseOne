-- ============================================================================
-- 0009_inventory_menu_seed：库存模块默认后台菜单种子。
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段存 postmeta；权限码 stock:read。
-- 幂等：posts 与 postmeta 均采用冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    (1, 'menu', '/inventory/stock', '库存管理', 'published', 'public', NOW()),
    (1, 'menu', '/inventory/logs', '库存流水', 'published', 'public', NOW()),
    (1, 'menu', '/inventory/alerts', '补货提醒', 'published', 'public', NOW()),
    (1, 'menu', '/inventory/recipes', '配方管理', 'published', 'public', NOW())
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
        ('/inventory/stock', 'permission', 'stock:read')
        , ('/inventory/stock', 'icon', 'Warehouse')
        , ('/inventory/stock', 'groupKey', 'inventory')
        , ('/inventory/stock', 'groupTitle', '库存')
        , ('/inventory/stock', 'groupOrder', '27')
        , ('/inventory/stock', 'order', '10')
        , ('/inventory/logs', 'permission', 'stock:read')
        , ('/inventory/logs', 'icon', 'History')
        , ('/inventory/logs', 'groupKey', 'inventory')
        , ('/inventory/logs', 'groupTitle', '库存')
        , ('/inventory/logs', 'groupOrder', '27')
        , ('/inventory/logs', 'order', '20')
        , ('/inventory/alerts', 'permission', 'stock:read')
        , ('/inventory/alerts', 'icon', 'FileCheck')
        , ('/inventory/alerts', 'groupKey', 'inventory')
        , ('/inventory/alerts', 'groupTitle', '库存')
        , ('/inventory/alerts', 'groupOrder', '27')
        , ('/inventory/alerts', 'order', '30')
        , ('/inventory/recipes', 'permission', 'stock:read')
        , ('/inventory/recipes', 'icon', 'Template')
        , ('/inventory/recipes', 'groupKey', 'inventory')
        , ('/inventory/recipes', 'groupTitle', '库存')
        , ('/inventory/recipes', 'groupOrder', '27')
        , ('/inventory/recipes', 'order', '40')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE m.tenant_id = 1 AND p.tenant_id = 1 AND p.post_type = 'menu'
  AND m.post_id = p.id AND m.meta_key = v.meta_key;

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 1, p.id, v.meta_key, v.meta_value
FROM cbos.posts AS p
JOIN (
    VALUES
        ('/inventory/stock', 'permission', 'stock:read')
        , ('/inventory/stock', 'icon', 'Warehouse')
        , ('/inventory/stock', 'groupKey', 'inventory')
        , ('/inventory/stock', 'groupTitle', '库存')
        , ('/inventory/stock', 'groupOrder', '27')
        , ('/inventory/stock', 'order', '10')
        , ('/inventory/logs', 'permission', 'stock:read')
        , ('/inventory/logs', 'icon', 'History')
        , ('/inventory/logs', 'groupKey', 'inventory')
        , ('/inventory/logs', 'groupTitle', '库存')
        , ('/inventory/logs', 'groupOrder', '27')
        , ('/inventory/logs', 'order', '20')
        , ('/inventory/alerts', 'permission', 'stock:read')
        , ('/inventory/alerts', 'icon', 'FileCheck')
        , ('/inventory/alerts', 'groupKey', 'inventory')
        , ('/inventory/alerts', 'groupTitle', '库存')
        , ('/inventory/alerts', 'groupOrder', '27')
        , ('/inventory/alerts', 'order', '30')
        , ('/inventory/recipes', 'permission', 'stock:read')
        , ('/inventory/recipes', 'icon', 'Template')
        , ('/inventory/recipes', 'groupKey', 'inventory')
        , ('/inventory/recipes', 'groupTitle', '库存')
        , ('/inventory/recipes', 'groupOrder', '27')
        , ('/inventory/recipes', 'order', '40')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE p.tenant_id = 1 AND p.post_type = 'menu';
