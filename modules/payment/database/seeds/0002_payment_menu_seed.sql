-- ============================================================================
-- 0002_payment_menu_seed：支付体系默认后台菜单种子。
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段存 postmeta；权限码 payment:read。
-- 幂等：posts 与 postmeta 均采用冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    ('default', 'menu', '/payment/payments', '支付记录', 'published', 'public', NOW()),
    ('default', 'menu', '/payment/refunds', '退款审批', 'published', 'public', NOW()),
    ('default', 'menu', '/payment/reconciliation', '对账差异', 'published', 'public', NOW())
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
        ('/payment/payments', 'permission', 'payment:read'),
        ('/payment/payments', 'icon', 'CreditCard'),
        ('/payment/payments', 'groupKey', 'payment'),
        ('/payment/payments', 'groupTitle', '支付退款'),
        ('/payment/payments', 'groupOrder', '50'),
        ('/payment/payments', 'order', '10'),
        ('/payment/refunds', 'permission', 'payment:read'),
        ('/payment/refunds', 'icon', 'CreditCardRefund'),
        ('/payment/refunds', 'groupKey', 'payment'),
        ('/payment/refunds', 'groupTitle', '支付退款'),
        ('/payment/refunds', 'groupOrder', '50'),
        ('/payment/refunds', 'order', '20'),
        ('/payment/reconciliation', 'permission', 'payment:read'),
        ('/payment/reconciliation', 'icon', 'FileCheck'),
        ('/payment/reconciliation', 'groupKey', 'payment'),
        ('/payment/reconciliation', 'groupTitle', '支付退款'),
        ('/payment/reconciliation', 'groupOrder', '50'),
        ('/payment/reconciliation', 'order', '30')
) AS meta(slug, meta_key, meta_value)
WHERE p.tenant_id = 'default' AND p.post_type = 'menu' AND p.slug = meta.slug
ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
    SET meta_value = EXCLUDED.meta_value;
