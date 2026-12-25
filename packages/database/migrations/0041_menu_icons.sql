-- ============================================================================
-- menu_icons：把「系统」分组排到最后，并为各页面菜单写入语义化图标名。
-- 约定：图标名对应前端 AppSidebar 的 Tabler 图标映射表；分组排序由 groupOrder 决定。
-- 幂等：按唯一元数据键冲突更新，可重复执行。
-- ============================================================================

INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
SELECT 'default', p.id, meta.meta_key, meta.meta_value
FROM cbos.posts AS p
CROSS JOIN (
    VALUES
        ('/', 'icon', 'LayoutDashboard'),
        ('/content/posts', 'icon', 'FileText'),
        ('/content/pages', 'icon', 'File'),
        ('/media', 'icon', 'Image'),
        ('/content/terms', 'icon', 'Tags'),
        ('/content/sites', 'icon', 'Globe'),
        ('/options', 'icon', 'Settings'),
        ('/logs', 'icon', 'ScrollText'),
        ('/options', 'groupOrder', '40'),
        ('/logs', 'groupOrder', '40')
) AS meta(slug, meta_key, meta_value)
WHERE p.tenant_id = 'default' AND p.post_type = 'menu' AND p.slug = meta.slug
ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
    SET meta_value = EXCLUDED.meta_value;
