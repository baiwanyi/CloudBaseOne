-- ============================================================================
-- 0062_inventory_sku_fields：商品 SKU 增加物料/配方字段（库存与配方域依赖）
-- 复用约定：与 modules/product/database/schema/0007_product_domain.sql 的最终列定义一致。
-- 关键约束：item_type 仅 PRODUCT/MATERIAL；仅 PRODUCT 可启用 use_recipe；unit 为计量单位。
-- 幂等：ADD COLUMN IF NOT EXISTS + 约束存在性判断，可重复执行。
-- ============================================================================

ALTER TABLE cbos.product_skus ADD COLUMN IF NOT EXISTS item_type TEXT NOT NULL DEFAULT 'PRODUCT';
ALTER TABLE cbos.product_skus ADD COLUMN IF NOT EXISTS use_recipe BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE cbos.product_skus ADD COLUMN IF NOT EXISTS unit TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'ck_product_skus_item_type'
          AND conrelid = 'cbos.product_skus'::regclass
    ) THEN
        ALTER TABLE cbos.product_skus
            ADD CONSTRAINT ck_product_skus_item_type CHECK (item_type IN ('PRODUCT', 'MATERIAL'));
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'ck_product_skus_use_recipe'
          AND conrelid = 'cbos.product_skus'::regclass
    ) THEN
        ALTER TABLE cbos.product_skus
            ADD CONSTRAINT ck_product_skus_use_recipe CHECK (NOT use_recipe OR item_type = 'PRODUCT');
    END IF;
END $$;
