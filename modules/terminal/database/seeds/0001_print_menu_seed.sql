-- ============================================================================
-- 0001_print_menu_seed：终端打印默认后台菜单种子。
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段存 postmeta；权限码 product:update。
-- 幂等：posts 与 postmeta 均采用冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES
    (1, 'menu', '/terminal/print', '打印设备与模板', 'published', 'public', NOW())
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
        ('/terminal/print', 'permission', 'product:update')
        , ('/terminal/print', 'icon', 'Printer')
        , ('/terminal/print', 'groupKey', 'terminal')
        , ('/terminal/print', 'groupTitle', '终端打印')
        , ('/terminal/print', 'groupOrder', '58')
        , ('/terminal/print', 'order', '10')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE m.tenant_id = 1 AND p.tenant_id = 1 AND p.post_type = 'menu'
  AND m.post_id = p.id AND m.meta_key = v.meta_key;

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 1, p.id, v.meta_key, v.meta_value
FROM cbos.posts AS p
JOIN (
    VALUES
        ('/terminal/print', 'permission', 'product:update')
        , ('/terminal/print', 'icon', 'Printer')
        , ('/terminal/print', 'groupKey', 'terminal')
        , ('/terminal/print', 'groupTitle', '终端打印')
        , ('/terminal/print', 'groupOrder', '58')
        , ('/terminal/print', 'order', '10')
) AS v(slug, meta_key, meta_value) ON v.slug = p.slug
WHERE p.tenant_id = 1 AND p.post_type = 'menu';
