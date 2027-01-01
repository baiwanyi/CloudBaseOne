-- ============================================================================
-- 0016_public_option_seed：公开配置白名单默认种子。
-- 约定：与迁移 0137 及 options 云函数 PUBLIC_OPTION_KEYS 对齐，默认放行站点元信息与图片处理配置键。
-- 幂等：ON CONFLICT (tenant_id, config_key) DO NOTHING，可重复执行。
-- ============================================================================

INSERT INTO cbos.public_option (tenant_id, config_key)
VALUES
    (1, 'site_appname'),
    (1, 'site_slogan'),
    (1, 'site_author'),
    (1, 'site_description'),
    (1, 'site_keywords'),
    (1, 'default_lang'),
    (1, 'image_thumbnail_mode'),
    (1, 'image_thumbnail_width'),
    (1, 'image_thumbnail_height'),
    (1, 'image_crop_mode'),
    (1, 'image_crop_width'),
    (1, 'image_crop_height'),
    (1, 'image_crop_offset_x'),
    (1, 'image_crop_offset_y'),
    (1, 'image_crop_gravity'),
    (1, 'image_rotate'),
    (1, 'image_format'),
    (1, 'image_quality'),
    (1, 'image_blur_radius'),
    (1, 'image_blur_sigma'),
    (1, 'image_sharpen'),
    (1, 'post_thumbnail_size'),
    (1, 'page_thumbnail_size'),
    (1, 'category_thumbnail_size'),
    (1, 'tag_thumbnail_size')
ON CONFLICT (tenant_id, config_key) DO NOTHING;
