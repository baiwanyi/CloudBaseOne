-- ============================================================================
-- 0064_collection_quote_domain：收款接龙与专属报价域表
-- 约定：接龙支付成功生成 orders(channel='COLLECTION')，参与记录按 (tenant_id, activity_id, customer_id) 幂等；
--       专属报价按 scene_code 与顾客归属命中，优惠策略 DISALLOWED/SPECIFIC_COUPONS/ALLOW_ALL 限制券与积分。
-- 安全：四表启用 ENABLE + FORCE RLS 与 tenant_isolation；金额整数分。
-- ============================================================================

ALTER TABLE cbos.orders DROP CONSTRAINT IF EXISTS ck_orders_channel;
ALTER TABLE cbos.orders ADD CONSTRAINT ck_orders_channel CHECK (channel IN ('POS', 'DELIVERY', 'MALL', 'COLLECTION'));

CREATE TABLE IF NOT EXISTS cbos.collection_activity (
    id             BIGSERIAL PRIMARY KEY,
    tenant_id      BIGINT NOT NULL,
    title          TEXT NOT NULL,
    description    TEXT NOT NULL DEFAULT '',
    target_amount_cents BIGINT NOT NULL DEFAULT 0,
    collected_cents BIGINT NOT NULL DEFAULT 0,
    status         SMALLINT NOT NULL DEFAULT 0,
    start_at       TIMESTAMPTZ NOT NULL,
    end_at         TIMESTAMPTZ NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_collection_activity CHECK (
        title <> '' AND char_length(title) <= 128 AND target_amount_cents >= 0
        AND collected_cents >= 0 AND status IN (0, 1, 2) AND start_at < end_at
    )
);
CREATE INDEX IF NOT EXISTS idx_collection_active ON cbos.collection_activity (tenant_id, status, start_at, end_at);

CREATE TABLE IF NOT EXISTS cbos.collection_participant (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    activity_id BIGINT NOT NULL REFERENCES cbos.collection_activity (id) ON DELETE CASCADE,
    customer_id BIGINT NOT NULL REFERENCES cbos.customer (id) ON DELETE CASCADE,
    amount_cents BIGINT NOT NULL,
    payment_id  BIGINT NULL,
    order_id    BIGINT NULL,
    status      SMALLINT NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_collection_participant UNIQUE (tenant_id, activity_id, customer_id),
    CONSTRAINT ck_collection_participant CHECK (amount_cents > 0 AND status IN (0, 1, 2))
);

CREATE TABLE IF NOT EXISTS cbos.customer_quote (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL,
    scene_code      TEXT NOT NULL,
    customer_id     BIGINT NOT NULL REFERENCES cbos.customer (id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    discount_policy TEXT NOT NULL DEFAULT 'ALLOW_ALL',
    allowed_coupon_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    status          SMALLINT NOT NULL DEFAULT 0,
    valid_until     TIMESTAMPTZ NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_customer_quote CHECK (
        scene_code ~ '^[A-Za-z0-9_-]{4,32}$' AND title <> '' AND char_length(title) <= 128
        AND discount_policy IN ('DISALLOWED', 'SPECIFIC_COUPONS', 'ALLOW_ALL')
        AND status IN (0, 1, 2, 3) AND jsonb_typeof(allowed_coupon_ids) = 'array'
    )
);
CREATE INDEX IF NOT EXISTS idx_customer_quote_lookup ON cbos.customer_quote (tenant_id, scene_code, customer_id, status);

CREATE TABLE IF NOT EXISTS cbos.customer_quote_item (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    quote_id    BIGINT NOT NULL REFERENCES cbos.customer_quote (id) ON DELETE CASCADE,
    sku_id      BIGINT NOT NULL,
    price_cents BIGINT NOT NULL,
    quantity    INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT uq_customer_quote_item UNIQUE (tenant_id, quote_id, sku_id),
    CONSTRAINT ck_customer_quote_item CHECK (price_cents >= 0 AND quantity BETWEEN 1 AND 999)
);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['collection_activity', 'collection_participant', 'customer_quote', 'customer_quote_item'] LOOP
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
