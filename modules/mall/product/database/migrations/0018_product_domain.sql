-- ============================================================================
-- 0018_product_domain（增量迁移）：商品域 PostgreSQL 表（商品 / SKU / 分类 / 品牌 / 属性 / 库存）
--
-- 建模约定：全部表以 tenant_id 隔离；价格使用 BIGINT 整数分（_cents），规格值与图片使用 JSONB。
-- 关系约束：分类父子、商品与 SKU、属性绑定均为显式外键；库存流水与价格日志不设外键以保留历史轨迹。
-- 幂等与安全：全部 IF NOT EXISTS；RLS 按租户隔离，策略以 DROP POLICY IF EXISTS 后重建。
-- ============================================================================

-- 商品分类（树形）
CREATE TABLE IF NOT EXISTS cbos.product_categories (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    parent_id  BIGINT NULL REFERENCES cbos.product_categories (id) ON DELETE RESTRICT,
    name       TEXT NOT NULL,
    image      TEXT NULL,
    sort       INTEGER NOT NULL DEFAULT 0,
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_product_categories_parent ON cbos.product_categories (tenant_id, parent_id);
CREATE INDEX IF NOT EXISTS idx_product_categories_sort ON cbos.product_categories (tenant_id, sort);

-- 商品品牌
CREATE TABLE IF NOT EXISTS cbos.product_brands (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    name        TEXT NOT NULL,
    image       TEXT NULL,
    description TEXT NULL,
    sort        INTEGER NOT NULL DEFAULT 0,
    status      SMALLINT NOT NULL DEFAULT 1,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_brands_name UNIQUE (tenant_id, name)
);
CREATE INDEX IF NOT EXISTS idx_product_brands_sort ON cbos.product_brands (tenant_id, sort);

-- 属性分组
CREATE TABLE IF NOT EXISTS cbos.product_attribute_groups (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    name       TEXT NOT NULL,
    sort       INTEGER NOT NULL DEFAULT 0,
    status     SMALLINT NOT NULL DEFAULT 1,
    remark     TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_attribute_groups_name UNIQUE (tenant_id, name)
);
CREATE INDEX IF NOT EXISTS idx_product_attribute_groups_sort ON cbos.product_attribute_groups (tenant_id, sort);

-- 属性定义
CREATE TABLE IF NOT EXISTS cbos.product_attributes (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    group_id    BIGINT NOT NULL REFERENCES cbos.product_attribute_groups (id) ON DELETE RESTRICT,
    name        TEXT NOT NULL,
    input_type  TEXT NOT NULL DEFAULT 'input',
    is_required BOOLEAN NOT NULL DEFAULT FALSE,
    sort        INTEGER NOT NULL DEFAULT 0,
    status      SMALLINT NOT NULL DEFAULT 1,
    remark      TEXT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_attributes_name UNIQUE (tenant_id, group_id, name),
    CONSTRAINT ck_product_attributes_input_type CHECK (input_type IN ('input', 'single', 'multi'))
);
CREATE INDEX IF NOT EXISTS idx_product_attributes_group ON cbos.product_attributes (tenant_id, group_id, sort);

-- 属性预设值
CREATE TABLE IF NOT EXISTS cbos.product_attribute_values (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    attribute_id BIGINT NOT NULL REFERENCES cbos.product_attributes (id) ON DELETE CASCADE,
    value        TEXT NOT NULL,
    sort         INTEGER NOT NULL DEFAULT 0,
    status       SMALLINT NOT NULL DEFAULT 1,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_attribute_values UNIQUE (tenant_id, attribute_id, value)
);
CREATE INDEX IF NOT EXISTS idx_product_attribute_values_attr ON cbos.product_attribute_values (tenant_id, attribute_id, sort);

-- 分类-属性绑定
CREATE TABLE IF NOT EXISTS cbos.product_category_attributes (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    category_id  BIGINT NOT NULL REFERENCES cbos.product_categories (id) ON DELETE CASCADE,
    attribute_id BIGINT NOT NULL REFERENCES cbos.product_attributes (id) ON DELETE CASCADE,
    is_required  BOOLEAN NOT NULL DEFAULT FALSE,
    sort         INTEGER NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_category_attributes UNIQUE (tenant_id, category_id, attribute_id)
);
CREATE INDEX IF NOT EXISTS idx_product_category_attributes_cat ON cbos.product_category_attributes (tenant_id, category_id);

-- 商品 SPU
CREATE TABLE IF NOT EXISTS cbos.products (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    category_id  BIGINT NULL REFERENCES cbos.product_categories (id) ON DELETE SET NULL,
    brand_id     BIGINT NULL REFERENCES cbos.product_brands (id) ON DELETE SET NULL,
    code         TEXT NULL,
    title        TEXT NOT NULL,
    summary      TEXT NULL,
    details      TEXT NULL,
    suggest_price_cents BIGINT NOT NULL DEFAULT 0,
    has_sku      BOOLEAN NOT NULL DEFAULT FALSE,
    cover        TEXT NULL,
    images       JSONB NOT NULL DEFAULT '[]'::jsonb,
    mall_visible BOOLEAN NOT NULL DEFAULT FALSE,
    mall_channel TEXT NOT NULL DEFAULT 'GENERAL',
    status       SMALLINT NOT NULL DEFAULT 1,
    sort         INTEGER NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_products_code UNIQUE (tenant_id, code),
    CONSTRAINT ck_products_status CHECK (status IN (-1, 0, 1)),
    CONSTRAINT ck_products_mall_channel CHECK (mall_channel IN ('GENERAL', 'SEASONAL', 'CUSTOM'))
);
CREATE INDEX IF NOT EXISTS idx_products_status_sort ON cbos.products (tenant_id, status, sort);
CREATE INDEX IF NOT EXISTS idx_products_category ON cbos.products (tenant_id, category_id);
CREATE INDEX IF NOT EXISTS idx_products_brand ON cbos.products (tenant_id, brand_id);

-- 商品 SKU
CREATE TABLE IF NOT EXISTS cbos.product_skus (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    spu_id     BIGINT NOT NULL REFERENCES cbos.products (id) ON DELETE CASCADE,
    spec_name  TEXT NOT NULL DEFAULT '',
    spec_value JSONB NOT NULL DEFAULT '{}'::jsonb,
    price_cents BIGINT NOT NULL DEFAULT 0,
    stock      INTEGER NOT NULL DEFAULT 0,
    code       TEXT NULL,
    image      TEXT NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_skus_code UNIQUE (tenant_id, code),
    CONSTRAINT ck_product_skus_stock CHECK (stock >= 0)
);
CREATE INDEX IF NOT EXISTS idx_product_skus_spu ON cbos.product_skus (tenant_id, spu_id);

-- SPU 属性值
CREATE TABLE IF NOT EXISTS cbos.product_spu_attributes (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    spu_id       BIGINT NOT NULL REFERENCES cbos.products (id) ON DELETE CASCADE,
    attribute_id BIGINT NOT NULL REFERENCES cbos.product_attributes (id) ON DELETE RESTRICT,
    value        TEXT NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_spu_attributes UNIQUE (tenant_id, spu_id, attribute_id)
);
CREATE INDEX IF NOT EXISTS idx_product_spu_attributes_attr ON cbos.product_spu_attributes (tenant_id, attribute_id);

-- 库存流水（保留历史轨迹，不设外键；ref_id 与 sku_id 组合保证同单幂等）
CREATE TABLE IF NOT EXISTS cbos.product_stock_logs (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    sku_id     BIGINT NOT NULL,
    sku_code   TEXT NULL,
    before     INTEGER NOT NULL,
    after      INTEGER NOT NULL,
    change     INTEGER NOT NULL,
    type       SMALLINT NOT NULL,
    ref_id     TEXT NULL,
    remark     TEXT NULL,
    operator   TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_stock_logs_ref UNIQUE (tenant_id, ref_id, sku_id, type)
);
CREATE INDEX IF NOT EXISTS idx_product_stock_logs_sku ON cbos.product_stock_logs (tenant_id, sku_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_stock_logs_ref ON cbos.product_stock_logs (tenant_id, ref_id);

-- 价格变更日志
CREATE TABLE IF NOT EXISTS cbos.product_price_logs (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    spu_id     BIGINT NOT NULL,
    old_price_cents BIGINT NOT NULL DEFAULT 0,
    new_price_cents BIGINT NOT NULL DEFAULT 0,
    operator   TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_product_price_logs_spu ON cbos.product_price_logs (tenant_id, spu_id, created_at DESC);

-- 租户隔离：商品域全部表按 tenant_id 强制行级安全
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'product_categories', 'product_brands', 'product_attribute_groups', 'product_attributes',
        'product_attribute_values', 'product_category_attributes', 'products', 'product_skus',
        'product_spu_attributes', 'product_stock_logs', 'product_price_logs'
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
