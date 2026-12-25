-- ============================================================================
-- 0043_menu_category_icon：分类管理图标改为 ListTree，与标签管理的 Tag 区分。
-- 幂等：按唯一元数据键冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 'default', p.id, 'icon', 'ListTree'
FROM cbos.posts AS p
WHERE p.tenant_id = 'default' AND p.post_type = 'menu' AND p.slug = '/content/categories'
ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
    SET meta_value = EXCLUDED.meta_value;
