-- ============================================================================
-- 0039_mall_domain：商城 6.1 域表（场景短码、配额计数、顾客收货地址、商城运费模板）
-- 约定：商城商品复用 products 的 mall_visible/mall_channel；地址归属 customer_id；运费规则存 rule_json。
-- 安全：四张表均含 tenant_id 并启用 ENABLE + FORCE RLS 与 tenant_isolation 策略；scene_code 公开解析走 SECURITY DEFINER RPC。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，策略先 DROP 后建。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.scene_code (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    code       TEXT NOT NULL,
    code_type  TEXT NOT NULL,
    store_id   BIGINT NULL,
    biz_id     BIGINT NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    expires_at TIMESTAMPTZ NULL,
    remark     TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_scene_code UNIQUE (code),
    CONSTRAINT ck_scene_code_format CHECK (code ~ '^[A-Za-z0-9_-]{4,32}$'),
    CONSTRAINT ck_scene_code_type CHECK (code_type IN ('MERCHANT_HOME', 'CUSTOMER_QUOTE', 'AGENT_SCENE', 'COLLECTION', 'MALL')),
    CONSTRAINT ck_scene_code_status CHECK (status IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_scene_code_tenant ON cbos.scene_code (tenant_id, code_type, status);

CREATE TABLE IF NOT EXISTS cbos.quota_counter (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    quota_key   TEXT NOT NULL,
    period      TEXT NOT NULL DEFAULT '',
    used        BIGINT NOT NULL DEFAULT 0,
    limit_value BIGINT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_quota_counter UNIQUE (tenant_id, quota_key, period),
    CONSTRAINT ck_quota_counter_key CHECK (quota_key IN ('mall_sku', 'mall_order_monthly')),
    CONSTRAINT ck_quota_counter_period CHECK (period = '' OR period ~ '^[0-9]{4}-[0-9]{2}$'),
    CONSTRAINT ck_quota_counter_used CHECK (used >= 0),
    CONSTRAINT ck_quota_counter_limit CHECK (limit_value IS NULL OR (limit_value >= 0 AND limit_value <= 1000000))
);
CREATE INDEX IF NOT EXISTS idx_quota_counter_tenant ON cbos.quota_counter (tenant_id, quota_key);

CREATE TABLE IF NOT EXISTS cbos.customer_address (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    customer_id BIGINT NOT NULL,
    receiver    TEXT NOT NULL,
    phone       TEXT NOT NULL,
    region      TEXT NOT NULL DEFAULT '',
    detail      TEXT NOT NULL,
    is_default  BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_customer_address_receiver CHECK (receiver <> '' AND char_length(receiver) <= 64),
    CONSTRAINT ck_customer_address_phone CHECK (phone ~ '^[0-9+\- ]{5,32}$'),
    CONSTRAINT ck_customer_address_region CHECK (char_length(region) <= 128),
    CONSTRAINT ck_customer_address_detail CHECK (detail <> '' AND char_length(detail) <= 256)
);
CREATE INDEX IF NOT EXISTS idx_customer_address_owner ON cbos.customer_address (tenant_id, customer_id, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_address_default ON cbos.customer_address (tenant_id, customer_id) WHERE is_default;

CREATE TABLE IF NOT EXISTS cbos.mall_freight_template (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    name       TEXT NOT NULL,
    rule_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
    status     SMALLINT NOT NULL DEFAULT 1,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_mall_freight_name CHECK (name <> '' AND char_length(name) <= 64),
    CONSTRAINT ck_mall_freight_rule CHECK (jsonb_typeof(rule_json) = 'object'),
    CONSTRAINT ck_mall_freight_status CHECK (status IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_mall_freight_tenant ON cbos.mall_freight_template (tenant_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mall_freight_default ON cbos.mall_freight_template (tenant_id) WHERE is_default;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['scene_code', 'quota_counter', 'customer_address', 'mall_freight_template'] LOOP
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
