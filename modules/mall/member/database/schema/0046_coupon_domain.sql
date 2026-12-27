-- ============================================================================
-- 0046_coupon_domain：优惠券域表（模板 / 用户券 / 券日志）
-- 约定：金额整数分，discount_rate 为唯一数值比例列；模板状态 DRAFT/ACTIVE/EXPIRED/DISABLED；
--       用户券状态 UNUSED/USED/REFUNDED/EXPIRED，领取与核销幂等由唯一索引保证。
-- 安全：三张表均启用 ENABLE + FORCE RLS 与 tenant_isolation；顾客券按 customer_id 归属。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.coupon_template (
    id                BIGSERIAL PRIMARY KEY,
    tenant_id         BIGINT NOT NULL,
    type              TEXT NOT NULL,
    name              TEXT NOT NULL,
    value_cents       BIGINT NOT NULL DEFAULT 0,
    discount_rate     NUMERIC(5, 4) NOT NULL DEFAULT 1,
    min_amount_cents  BIGINT NOT NULL DEFAULT 0,
    total_count       INTEGER NOT NULL,
    remain_count      INTEGER NOT NULL,
    per_user_limit    INTEGER NOT NULL DEFAULT 1,
    start_at          TIMESTAMPTZ NOT NULL,
    end_at            TIMESTAMPTZ NOT NULL,
    scene_code        TEXT NULL,
    status            SMALLINT NOT NULL DEFAULT 1,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_coupon_template_scene_name UNIQUE (tenant_id, name, scene_code),
    CONSTRAINT ck_coupon_template_type CHECK (type IN ('FULL_REDUCTION', 'DISCOUNT', 'NEWCOMER', 'FREIGHT')),
    CONSTRAINT ck_coupon_template_status CHECK (status IN (0, 1, 2, 3)),
    CONSTRAINT ck_coupon_template_range CHECK (
        start_at < end_at
        AND value_cents >= 0 AND value_cents <= 1000000000
        AND min_amount_cents >= 0 AND min_amount_cents <= 1000000000
        AND total_count > 0 AND total_count <= 1000000
        AND remain_count >= 0 AND remain_count <= total_count
        AND per_user_limit > 0 AND per_user_limit <= 100
        AND discount_rate > 0 AND discount_rate <= 1
    ),
    CONSTRAINT ck_coupon_template_scene CHECK (scene_code IS NULL OR scene_code ~ '^[A-Za-z0-9_-]{4,32}$')
);
CREATE INDEX IF NOT EXISTS idx_coupon_template_active ON cbos.coupon_template (tenant_id, status, start_at, end_at);

CREATE TABLE IF NOT EXISTS cbos.user_coupon (
    id            BIGSERIAL PRIMARY KEY,
    tenant_id     BIGINT NOT NULL,
    customer_id   BIGINT NOT NULL REFERENCES cbos.customer (id) ON DELETE CASCADE,
    template_id   BIGINT NOT NULL REFERENCES cbos.coupon_template (id) ON DELETE RESTRICT,
    code          TEXT NOT NULL,
    receive_batch TEXT NOT NULL DEFAULT '',
    status        TEXT NOT NULL DEFAULT 'UNUSED',
    order_id      BIGINT NULL,
    received_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    used_at       TIMESTAMPTZ NULL,
    expire_at     TIMESTAMPTZ NOT NULL,
    CONSTRAINT uq_user_coupon_code UNIQUE (tenant_id, code),
    CONSTRAINT uq_user_coupon_receive UNIQUE (tenant_id, customer_id, template_id, receive_batch),
    CONSTRAINT ck_user_coupon_status CHECK (status IN ('UNUSED', 'USED', 'REFUNDED', 'EXPIRED')),
    CONSTRAINT ck_user_coupon_code CHECK (code ~ '^[A-Za-z0-9_-]{6,64}$'),
    CONSTRAINT ck_user_coupon_batch CHECK (char_length(receive_batch) <= 64)
);
CREATE INDEX IF NOT EXISTS idx_user_coupon_owner ON cbos.user_coupon (tenant_id, customer_id, status, expire_at);
CREATE INDEX IF NOT EXISTS idx_user_coupon_order ON cbos.user_coupon (tenant_id, order_id) WHERE order_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_coupon_use_order ON cbos.user_coupon (tenant_id, order_id, template_id) WHERE order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS cbos.coupon_log (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    coupon_id   BIGINT NOT NULL,
    customer_id BIGINT NOT NULL,
    action      TEXT NOT NULL,
    detail_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_coupon_log_action CHECK (action IN ('RECEIVE', 'USE', 'REFUND', 'EXPIRE'))
);
CREATE INDEX IF NOT EXISTS idx_coupon_log_coupon ON cbos.coupon_log (tenant_id, coupon_id, created_at DESC);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['coupon_template', 'user_coupon', 'coupon_log'] LOOP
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
