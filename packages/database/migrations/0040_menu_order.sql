-- ============================================================================
-- menu_order：对齐内容管理分组的菜单排序，避免媒体库与分类管理同序。
-- 幂等：按唯一元数据键更新，可重复执行。
-- ============================================================================

UPDATE cbos.postmeta AS m
SET meta_value = meta.order_value
FROM cbos.posts AS p
CROSS JOIN (
    VALUES
        ('/media', '30'),
        ('/content/terms', '40'),
        ('/content/sites', '50')
) AS meta(slug, order_value)
WHERE m.tenant_id = 'default'
  AND p.tenant_id = m.tenant_id
  AND p.post_type = 'menu'
  AND p.slug = meta.slug
  AND m.post_id = p.id
  AND m.meta_key = 'order';
