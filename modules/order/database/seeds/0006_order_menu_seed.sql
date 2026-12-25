-- ============================================================================
-- 0006_order_menu_seed：订单履约模块默认后台菜单种子。
--
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段存 postmeta；权限码 order:read。
-- 幂等：posts 与 postmeta 均采用冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    ('default', 'menu', '/order/orders', '订单管理', 'published', 'public', NOW())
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
        ('/order/orders', 'permission', 'order:read'),
        ('/order/orders', 'icon', 'ShoppingCart'),
        ('/order/orders', 'groupKey', 'order'),
        ('/order/orders', 'groupTitle', '订单'),
        ('/order/orders', 'groupOrder', '45'),
        ('/order/orders', 'order', '10')
) AS meta(slug, meta_key, meta_value)
WHERE p.tenant_id = 'default' AND p.post_type = 'menu' AND p.slug = meta.slug
ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
    SET meta_value = EXCLUDED.meta_value;
