-- ============================================================================
-- 0151_menu_file_to_content：把文件管理移动到「内容管理」菜单分组。
-- 约定：菜单统一存 cbos.posts(post_type='menu')，展示字段存 cbos.postmeta。
-- 幂等：按唯一键冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 1, p.id, meta.meta_key, meta.meta_value
FROM cbos.posts AS p
CROSS JOIN (
    VALUES
        ('/uploads', 'groupKey', 'content'),
        ('/uploads', 'groupTitle', '内容管理'),
        ('/uploads', 'groupOrder', '30'),
        ('/uploads', 'order', '70')
) AS meta(slug, meta_key, meta_value)
WHERE p.tenant_id = 1 AND p.post_type = 'menu' AND p.slug = meta.slug
ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
    SET meta_value = EXCLUDED.meta_value;
