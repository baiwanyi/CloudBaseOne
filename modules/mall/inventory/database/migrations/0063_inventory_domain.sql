-- ============================================================================
-- 0017_inventory_domain：门店与库存域表（store / sku_store_stock / stock_log / stock_inbound / stock_alert / recipe）
-- 约定：库存粒度为 sku + store；SKU 主表 stock 字段仅保留租户级汇总快照，不参与扣减判定；
--       成本/进货价统一整数分，recipe.quantity 使用与 unit 一致的整数用量。
-- 安全：全部表启用 ENABLE + FORCE RLS，策略按 current_setting('app.current_tenant', true)::bigint；
--       扣减/回补以 (tenant_id, ref_id, type, sku_id) 部分唯一索引幂等，预警同一 sku+store 仅一条 OPEN。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，策略与唯一索引先判断/删后建。
-- ============================================================================

-- 门店主表：门店上下文由服务端推导，前端传入的 storeId 必须校验归属
CREATE TABLE IF NOT EXISTS cbos.store (
    id             BIGSERIAL PRIMARY KEY,
    tenant_id      BIGINT NOT NULL,
    code           TEXT NOT NULL,
    name           TEXT NOT NULL,
    address        TEXT NOT NULL DEFAULT '',
    phone          TEXT NOT NULL DEFAULT '',
    business_hours TEXT NOT NULL DEFAULT '',
    status         SMALLINT NOT NULL DEFAULT 1,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_store_code UNIQUE (tenant_id, code),
    CONSTRAINT ck_store_status CHECK (status IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_store_tenant_status ON cbos.store (tenant_id, status, id);

-- 按店库存：每 sku+store 一行，version 乐观锁，unit_cost_cents 为移动加权成本
CREATE TABLE IF NOT EXISTS cbos.sku_store_stock (
    id                BIGSERIAL PRIMARY KEY,
    tenant_id         BIGINT NOT NULL,
    store_id          BIGINT NOT NULL,
    sku_id            BIGINT NOT NULL,
    stock_qty         INTEGER NOT NULL DEFAULT 0,
    version           INTEGER NOT NULL DEFAULT 1,
    unit_cost_cents   BIGINT NOT NULL DEFAULT 0,
    stock_warning_qty INTEGER NOT NULL DEFAULT 0,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_sku_store_stock UNIQUE (tenant_id, store_id, sku_id),
    CONSTRAINT ck_sku_store_stock_qty CHECK (stock_qty >= 0),
    CONSTRAINT ck_sku_store_stock_version CHECK (version >= 1),
    CONSTRAINT ck_sku_store_stock_cost CHECK (unit_cost_cents >= 0),
    CONSTRAINT ck_sku_store_stock_warning CHECK (stock_warning_qty >= 0)
);
CREATE INDEX IF NOT EXISTS idx_sku_store_stock_sku ON cbos.sku_store_stock (tenant_id, sku_id);

-- 库存流水：类型唯一字典；ref_id 非空时按 (tenant_id, ref_id, type, sku_id) 幂等
CREATE TABLE IF NOT EXISTS cbos.stock_log (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    store_id   BIGINT NOT NULL,
    sku_id     BIGINT NOT NULL,
    before_qty INTEGER NOT NULL,
    after_qty  INTEGER NOT NULL,
    change_qty INTEGER NOT NULL,
    type       TEXT NOT NULL,
    ref_id     TEXT NULL,
    remark     TEXT NULL,
    operator   TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_stock_log_type CHECK (type IN ('SALE_DEDUCT', 'REFUND_RESTORE', 'CANCEL_RESTORE', 'INBOUND', 'STOCKTAKE_DIFF', 'MANUAL_ADJUST')),
    CONSTRAINT ck_stock_log_after CHECK (after_qty >= 0)
);
CREATE INDEX IF NOT EXISTS idx_stock_log_lookup ON cbos.stock_log (tenant_id, store_id, sku_id, created_at DESC, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_log_ref ON cbos.stock_log (tenant_id, ref_id, type, sku_id) WHERE ref_id IS NOT NULL;

-- 入库单：进货单价必填，总成本由服务端计算
CREATE TABLE IF NOT EXISTS cbos.stock_inbound (
    id               BIGSERIAL PRIMARY KEY,
    tenant_id        BIGINT NOT NULL,
    store_id         BIGINT NOT NULL,
    sku_id           BIGINT NOT NULL,
    quantity         INTEGER NOT NULL,
    unit_cost_cents  BIGINT NOT NULL,
    total_cost_cents BIGINT NOT NULL,
    supplier         TEXT NULL,
    operator_id      TEXT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_stock_inbound_qty CHECK (quantity > 0),
    CONSTRAINT ck_stock_inbound_cost CHECK (unit_cost_cents >= 0),
    CONSTRAINT ck_stock_inbound_total CHECK (total_cost_cents >= 0)
);
CREATE INDEX IF NOT EXISTS idx_stock_inbound_lookup ON cbos.stock_inbound (tenant_id, store_id, sku_id, created_at DESC);

-- 库存预警/补货提醒：同一 sku+store 仅允许一条 OPEN
CREATE TABLE IF NOT EXISTS cbos.stock_alert (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    store_id    BIGINT NOT NULL,
    sku_id      BIGINT NOT NULL,
    alert_type  TEXT NOT NULL DEFAULT 'LOW_STOCK',
    current_qty INTEGER NOT NULL,
    warning_qty INTEGER NOT NULL,
    suggest_qty INTEGER NOT NULL,
    status      TEXT NOT NULL DEFAULT 'OPEN',
    resolved_at TIMESTAMPTZ NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_stock_alert_type CHECK (alert_type IN ('LOW_STOCK', 'OUT_OF_STOCK')),
    CONSTRAINT ck_stock_alert_status CHECK (status IN ('OPEN', 'RESOLVED')),
    CONSTRAINT ck_stock_alert_qty CHECK (current_qty >= 0 AND warning_qty >= 0 AND suggest_qty >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_alert_open ON cbos.stock_alert (tenant_id, store_id, sku_id) WHERE status = 'OPEN';
CREATE INDEX IF NOT EXISTS idx_stock_alert_tenant ON cbos.stock_alert (tenant_id, status, created_at DESC);

-- 配方 BOM：同一成品多行物料；版本变更保留旧版本，status=1 为当前生效版本
CREATE TABLE IF NOT EXISTS cbos.recipe (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL,
    product_sku_id  BIGINT NOT NULL,
    material_sku_id BIGINT NOT NULL,
    quantity        BIGINT NOT NULL,
    unit            TEXT NOT NULL DEFAULT '',
    version         INTEGER NOT NULL DEFAULT 1,
    status          SMALLINT NOT NULL DEFAULT 1,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_recipe_item UNIQUE (tenant_id, product_sku_id, material_sku_id, version),
    CONSTRAINT ck_recipe_quantity CHECK (quantity > 0),
    CONSTRAINT ck_recipe_version CHECK (version >= 1),
    CONSTRAINT ck_recipe_status CHECK (status IN (0, 1)),
    CONSTRAINT ck_recipe_self CHECK (product_sku_id <> material_sku_id)
);
CREATE INDEX IF NOT EXISTS idx_recipe_product ON cbos.recipe (tenant_id, product_sku_id, status, version);

-- 租户隔离：本域全部表启用 ENABLE + FORCE RLS
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'store', 'sku_store_stock', 'stock_log', 'stock_inbound', 'stock_alert', 'recipe'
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
