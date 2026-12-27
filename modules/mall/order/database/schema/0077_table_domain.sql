-- ============================================================================
-- 0077_table_domain：门店桌台、预约时段与桌台订单关联
-- 约定：桌台状态 0 空闲 / 1 占用 / 2 待清台；主订单 main_order_id 关联 orders 七态；
--       加菜与合单复用 orders 与 order_items，不新建订单状态机。
-- 安全：三表启用 ENABLE + FORCE RLS 与 tenant_isolation；orders 增加桌台归因字段。
-- ============================================================================

ALTER TABLE cbos.orders ADD COLUMN IF NOT EXISTS table_id BIGINT NULL;
ALTER TABLE cbos.orders ADD COLUMN IF NOT EXISTS main_order_id BIGINT NULL;
ALTER TABLE cbos.orders ADD COLUMN IF NOT EXISTS reserve_slot TEXT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_table ON cbos.orders (tenant_id, table_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.store_table (
    id            BIGSERIAL PRIMARY KEY,
    tenant_id     BIGINT NOT NULL,
    store_id      BIGINT NOT NULL,
    code          TEXT NOT NULL,
    name          TEXT NOT NULL,
    seats         INTEGER NOT NULL DEFAULT 2,
    status        SMALLINT NOT NULL DEFAULT 0,
    main_order_id BIGINT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_store_table UNIQUE (tenant_id, store_id, code),
    CONSTRAINT ck_store_table CHECK (
        code ~ '^[A-Za-z0-9_-]{2,32}$' AND name <> '' AND seats > 0 AND seats <= 100
        AND status IN (0, 1, 2)
    )
);
CREATE INDEX IF NOT EXISTS idx_store_table_status ON cbos.store_table (tenant_id, store_id, status);

CREATE TABLE IF NOT EXISTS cbos.table_reservation (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    store_id    BIGINT NOT NULL,
    table_id    BIGINT NOT NULL REFERENCES cbos.store_table (id) ON DELETE CASCADE,
    customer_id BIGINT NULL,
    reserve_at  TIMESTAMPTZ NOT NULL,
    status      SMALLINT NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_table_reservation CHECK (status IN (0, 1, 2))
);
CREATE INDEX IF NOT EXISTS idx_table_reservation ON cbos.table_reservation (tenant_id, store_id, reserve_at);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['store_table', 'table_reservation'] LOOP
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
