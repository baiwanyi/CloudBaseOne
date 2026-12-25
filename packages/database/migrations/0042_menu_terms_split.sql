-- ============================================================================
-- 0042_menu_terms_split：把分类管理入口改为语义路径，并新增标签管理独立菜单。
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段存 cbos.postmeta。
-- 幂等：按唯一键冲突更新，可重复执行。
-- ============================================================================

UPDATE cbos.posts
SET slug = '/content/categories',
    updated_at = NOW()
WHERE tenant_id = 'default' AND post_type = 'menu' AND slug = '/content/terms';

SELECT setval(pg_get_serial_sequence('cbos.posts', 'id'), COALESCE((SELECT MAX(id) FROM cbos.posts), 1), true);

INSERT INTO cbos.posts (tenant_id, post_type, slug, title, status, visibility, published_at)
VALUES ('default', 'menu', '/content/tags', '标签管理', 'published', 'public', NOW())
ON CONFLICT (tenant_id, post_type, slug) DO UPDATE
    SET title = EXCLUDED.title,
        status = 'published',
        visibility = 'public',
        published_at = COALESCE(cbos.posts.published_at, NOW()),
        updated_at = NOW();

SELECT setval(pg_get_serial_sequence('cbos.postmeta', 'id'), COALESCE((SELECT MAX(id) FROM cbos.postmeta), 1), true);

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 'default', p.id, meta.meta_key, meta.meta_value
FROM cbos.posts AS p
CROSS JOIN (
    VALUES
        ('/content/tags', 'permission', 'content:read'),
        ('/content/tags', 'icon', 'Tag'),
        ('/content/tags', 'groupKey', 'content'),
        ('/content/tags', 'groupTitle', '内容管理'),
        ('/content/tags', 'groupOrder', '30'),
        ('/content/tags', 'order', '50'),
        ('/content/sites', 'order', '60')
) AS meta(slug, meta_key, meta_value)
WHERE p.tenant_id = 'default' AND p.post_type = 'menu' AND p.slug = meta.slug
ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
    SET meta_value = EXCLUDED.meta_value;
