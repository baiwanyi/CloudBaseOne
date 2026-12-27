-- ============================================================================
-- 0003_product_menu_seed：商品模块默认后台菜单种子。
--
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段存 postmeta；权限码 product:read。
-- 幂等：posts 与 postmeta 均采用冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    (1, 'menu', '/products', '商品管理', 'published', 'public', NOW()),
    (1, 'menu', '/product/categories', '分类管理', 'published', 'public', NOW()),
    (1, 'menu', '/product/brands', '品牌管理', 'published', 'public', NOW()),
    (1, 'menu', '/product/attributes', '属性管理', 'published', 'public', NOW()),
    (1, 'menu', '/product/sku-templates', '规格模板', 'published', 'public', NOW()),
    (1, 'menu', '/product/aftersale-templates', '售后模板', 'published', 'public', NOW()),
    (1, 'menu', '/product/price-logs', '价格日志', 'published', 'public', NOW())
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
        ('/products', 'permission', 'product:read')
        , ('/products', 'icon', 'Package')
        , ('/products', 'groupKey', 'product')
        , ('/products', 'groupTitle', '商品')
        , ('/products', 'groupOrder', '25')
        , ('/products', 'order', '10')
        , ('/product/categories', 'permission', 'product:read')
        , ('/product/categories', 'icon', 'Category')
        , ('/product/categories', 'groupKey', 'product')
        , ('/product/categories', 'groupTitle', '商品')
        , ('/product/categories', 'groupOrder', '25')
        , ('/product/categories', 'order', '20')
        , ('/product/brands', 'permission', 'product:read')
        , ('/product/brands', 'icon', 'Trademark')
        , ('/product/brands', 'groupKey', 'product')
        , ('/product/brands', 'groupTitle', '商品')
        , ('/product/brands', 'groupOrder', '25')
        , ('/product/brands', 'order', '30')
        , ('/product/attributes', 'permission', 'product:read')
        , ('/product/attributes', 'icon', 'Adjustments')
        , ('/product/attributes', 'groupKey', 'product')
        , ('/product/attributes', 'groupTitle', '商品')
        , ('/product/attributes', 'groupOrder', '25')
        , ('/product/attributes', 'order', '40')
        , ('/product/sku-templates', 'permission', 'product:read')
        , ('/product/sku-templates', 'icon', 'Template')
        , ('/product/sku-templates', 'groupKey', 'product')
        , ('/product/sku-templates', 'groupTitle', '商品')
        , ('/product/sku-templates', 'groupOrder', '25')
        , ('/product/sku-templates', 'order', '60')
        , ('/product/aftersale-templates', 'permission', 'product:read')
        , ('/product/aftersale-templates', 'icon', 'ReceiptRefund')
        , ('/product/aftersale-templates', 'groupKey', 'product')
        , ('/product/aftersale-templates', 'groupTitle', '商品')
        , ('/product/aftersale-templates', 'groupOrder', '25')
        , ('/product/aftersale-templates', 'order', '70')
        , ('/product/price-logs', 'permission', 'product:read')
        , ('/product/price-logs', 'icon', 'History')
        , ('/product/price-logs', 'groupKey', 'product')
        , ('/product/price-logs', 'groupTitle', '商品')
        , ('/product/price-logs', 'groupOrder', '25')
        , ('/product/price-logs', 'order', '80')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE m.tenant_id = 1 AND p.tenant_id = 1 AND p.post_type = 'menu'
  AND m.post_id = p.id AND m.meta_key = v.meta_key;

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 1, p.id, v.meta_key, v.meta_value
FROM cbos.posts AS p
JOIN (
    VALUES
        ('/products', 'permission', 'product:read')
        , ('/products', 'icon', 'Package')
        , ('/products', 'groupKey', 'product')
        , ('/products', 'groupTitle', '商品')
        , ('/products', 'groupOrder', '25')
        , ('/products', 'order', '10')
        , ('/product/categories', 'permission', 'product:read')
        , ('/product/categories', 'icon', 'Category')
        , ('/product/categories', 'groupKey', 'product')
        , ('/product/categories', 'groupTitle', '商品')
        , ('/product/categories', 'groupOrder', '25')
        , ('/product/categories', 'order', '20')
        , ('/product/brands', 'permission', 'product:read')
        , ('/product/brands', 'icon', 'Trademark')
        , ('/product/brands', 'groupKey', 'product')
        , ('/product/brands', 'groupTitle', '商品')
        , ('/product/brands', 'groupOrder', '25')
        , ('/product/brands', 'order', '30')
        , ('/product/attributes', 'permission', 'product:read')
        , ('/product/attributes', 'icon', 'Adjustments')
        , ('/product/attributes', 'groupKey', 'product')
        , ('/product/attributes', 'groupTitle', '商品')
        , ('/product/attributes', 'groupOrder', '25')
        , ('/product/attributes', 'order', '40')
        , ('/product/sku-templates', 'permission', 'product:read')
        , ('/product/sku-templates', 'icon', 'Template')
        , ('/product/sku-templates', 'groupKey', 'product')
        , ('/product/sku-templates', 'groupTitle', '商品')
        , ('/product/sku-templates', 'groupOrder', '25')
        , ('/product/sku-templates', 'order', '60')
        , ('/product/aftersale-templates', 'permission', 'product:read')
        , ('/product/aftersale-templates', 'icon', 'ReceiptRefund')
        , ('/product/aftersale-templates', 'groupKey', 'product')
        , ('/product/aftersale-templates', 'groupTitle', '商品')
        , ('/product/aftersale-templates', 'groupOrder', '25')
        , ('/product/aftersale-templates', 'order', '70')
        , ('/product/price-logs', 'permission', 'product:read')
        , ('/product/price-logs', 'icon', 'History')
        , ('/product/price-logs', 'groupKey', 'product')
        , ('/product/price-logs', 'groupTitle', '商品')
        , ('/product/price-logs', 'groupOrder', '25')
        , ('/product/price-logs', 'order', '80')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE p.tenant_id = 1 AND p.post_type = 'menu';
