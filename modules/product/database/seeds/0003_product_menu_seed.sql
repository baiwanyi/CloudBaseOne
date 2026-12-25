-- ============================================================================
-- 0003_product_menu_seed：商品模块默认后台菜单种子。
--
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段存 postmeta；权限码 product:read。
-- 幂等：posts 与 postmeta 均采用冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    ('default', 'menu', '/products', '商品管理', 'published', 'public', NOW()),
    ('default', 'menu', '/product/categories', '分类管理', 'published', 'public', NOW()),
    ('default', 'menu', '/product/brands', '品牌管理', 'published', 'public', NOW()),
    ('default', 'menu', '/product/attributes', '属性管理', 'published', 'public', NOW()),
    ('default', 'menu', '/product/stock', '库存管理', 'published', 'public', NOW()),
    ('default', 'menu', '/product/sku-templates', '规格模板', 'published', 'public', NOW()),
    ('default', 'menu', '/product/aftersale-templates', '售后模板', 'published', 'public', NOW()),
    ('default', 'menu', '/product/price-logs', '价格日志', 'published', 'public', NOW()),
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
        ('/products', 'permission', 'product:read'),
        ('/products', 'icon', 'Package'),
        ('/products', 'groupKey', 'product'),
        ('/products', 'groupTitle', '商品'),
        ('/products', 'groupOrder', '25'),
        ('/products', 'order', '10'),
        ('/product/categories', 'permission', 'product:read'),
        ('/product/categories', 'icon', 'Category'),
        ('/product/categories', 'groupKey', 'product'),
        ('/product/categories', 'groupTitle', '商品'),
        ('/product/categories', 'groupOrder', '25'),
        ('/product/categories', 'order', '20'),
        ('/product/brands', 'permission', 'product:read'),
        ('/product/brands', 'icon', 'Trademark'),
        ('/product/brands', 'groupKey', 'product'),
        ('/product/brands', 'groupTitle', '商品'),
        ('/product/brands', 'groupOrder', '25'),
        ('/product/brands', 'order', '30'),
        ('/product/attributes', 'permission', 'product:read'),
        ('/product/attributes', 'icon', 'Adjustments'),
        ('/product/attributes', 'groupKey', 'product'),
        ('/product/attributes', 'groupTitle', '商品'),
        ('/product/attributes', 'groupOrder', '25'),
        ('/product/attributes', 'order', '40'),
        ('/product/stock', 'permission', 'product:read'),
        ('/product/stock', 'icon', 'Warehouse'),
        ('/product/stock', 'groupKey', 'product'),
        ('/product/stock', 'groupTitle', '商品'),
        ('/product/stock', 'groupOrder', '25'),
        ('/product/stock', 'order', '50'),
        ('/product/sku-templates', 'permission', 'product:read'),
        ('/product/sku-templates', 'icon', 'Template'),
        ('/product/sku-templates', 'groupKey', 'product'),
        ('/product/sku-templates', 'groupTitle', '商品'),
        ('/product/sku-templates', 'groupOrder', '25'),
        ('/product/sku-templates', 'order', '60'),
        ('/product/aftersale-templates', 'permission', 'product:read'),
        ('/product/aftersale-templates', 'icon', 'ReceiptRefund'),
        ('/product/aftersale-templates', 'groupKey', 'product'),
        ('/product/aftersale-templates', 'groupTitle', '商品'),
        ('/product/aftersale-templates', 'groupOrder', '25'),
        ('/product/aftersale-templates', 'order', '70'),
        ('/product/price-logs', 'permission', 'product:read'),
        ('/product/price-logs', 'icon', 'History'),
        ('/product/price-logs', 'groupKey', 'product'),
        ('/product/price-logs', 'groupTitle', '商品'),
        ('/product/price-logs', 'groupOrder', '25'),
        ('/product/price-logs', 'order', '80')
) AS meta(slug, meta_key, meta_value)
WHERE p.tenant_id = 'default' AND p.post_type = 'menu' AND p.slug = meta.slug
ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
    SET meta_value = EXCLUDED.meta_value;
