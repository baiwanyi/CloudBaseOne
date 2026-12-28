-- ============================================================================
-- 0149_drop_product_file_relation_sync：移除基座内残留的商品引用触发器与图集提取函数
-- 背景：商品/分类/品牌/SKU 的表与触发器归属业务模块，基座不再承载业务表名与实体同步。
-- 说明：仅当对应表存在时删除触发器；业务模块迁移随后重建同名触发器与函数。
-- 安全：按表存在性判断，避免空库/无商品表环境报错；删除函数使用 IF EXISTS。
-- 幂等：DROP TRIGGER IF EXISTS / DROP FUNCTION IF EXISTS 可重复执行。
-- ============================================================================

DO $$
BEGIN
    IF to_regclass('cbos.products') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS trg_product_file_relations ON cbos.products;
    END IF;
    IF to_regclass('cbos.product_categories') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS trg_product_category_file_relations ON cbos.product_categories;
    END IF;
    IF to_regclass('cbos.product_brands') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS trg_product_brand_file_relations ON cbos.product_brands;
    END IF;
    IF to_regclass('cbos.product_skus') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS trg_product_sku_file_relations ON cbos.product_skus;
    END IF;
END $$;

DROP FUNCTION IF EXISTS public.sync_product_file_relations();
DROP FUNCTION IF EXISTS public.sync_product_category_file_relations();
DROP FUNCTION IF EXISTS public.sync_product_brand_file_relations();
DROP FUNCTION IF EXISTS public.sync_product_sku_file_relations();
DROP FUNCTION IF EXISTS public._file_urls_from_images(jsonb);
