-- ============================================================================
-- 0021_product_extensions（增量迁移）：商品扩展域表（SKU 模板 / 售后模板）
--
-- 建模约定：全部表以 tenant_id 隔离；商品通过 aftersale_template_id 关联售后模板。
-- 幂等与安全：全部 IF NOT EXISTS；RLS 策略以 DROP POLICY IF EXISTS 后重建。
-- ============================================================================

-- SKU 规格模板：保存规格组结构供商品编辑快速套用
CREATE TABLE IF NOT EXISTS cbos.product_sku_templates (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    name       TEXT NOT NULL,
    specs      JSONB NOT NULL DEFAULT '[]'::jsonb,
    sort       INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_sku_templates_name UNIQUE (tenant_id, name)
);
CREATE INDEX IF NOT EXISTS idx_product_sku_templates_sort ON cbos.product_sku_templates (tenant_id, sort);

-- 售后说明模板：正文以 Markdown 存储
CREATE TABLE IF NOT EXISTS cbos.product_aftersale_templates (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    title      TEXT NOT NULL,
    content    TEXT NOT NULL DEFAULT '',
    sort       INTEGER NOT NULL DEFAULT 0,
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_product_aftersale_templates_status CHECK (status IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_product_aftersale_templates_sort ON cbos.product_aftersale_templates (tenant_id, sort);

-- 商品关联售后模板
ALTER TABLE cbos.products
    ADD COLUMN IF NOT EXISTS aftersale_template_id BIGINT NULL
    REFERENCES cbos.product_aftersale_templates (id) ON DELETE SET NULL;

-- 租户隔离：本域全部表按 tenant_id 强制行级安全
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'product_sku_templates', 'product_aftersale_templates'
    ] LOOP
        EXECUTE format('ALTER TABLE cbos.%I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON cbos.%I', tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON cbos.%I USING (tenant_id = current_setting(''app.current_tenant'', true)::bigint) '
            || 'WITH CHECK (tenant_id = current_setting(''app.current_tenant'', true)::bigint)',
            tbl
        );
    END LOOP;
END $$;
