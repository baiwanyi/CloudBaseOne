-- ============================================================================
-- 0048_promotion_domain：营销活动域表（活动规则 / 命中日志）
-- 约定：满减、满折、包邮、充值赠送共用活动表，rules_json 只接受白名单整数键；
--       金额整数分，折扣比例用 discountRateMilli（千分比整数），避免浮点与数值列。
-- 安全：两表启用 ENABLE + FORCE RLS 与 tenant_isolation；命中日志按 (tenant_id, order_id, activity_id) 幂等。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.promotion_activity (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    type        TEXT NOT NULL,
    name        TEXT NOT NULL,
    rules_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
    start_at    TIMESTAMPTZ NOT NULL,
    end_at      TIMESTAMPTZ NOT NULL,
    status      SMALLINT NOT NULL DEFAULT 2,
    priority    INTEGER NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_promotion_activity_name UNIQUE (tenant_id, name, start_at),
    CONSTRAINT ck_promotion_activity_type CHECK (type IN ('FULL_REDUCTION', 'FULL_DISCOUNT', 'FREE_SHIPPING', 'RECHARGE_GIFT')),
    CONSTRAINT ck_promotion_activity_status CHECK (status IN (0, 1, 2, 3, 4)),
    CONSTRAINT ck_promotion_activity_time CHECK (start_at < end_at),
    CONSTRAINT ck_promotion_activity_priority CHECK (priority BETWEEN -1000 AND 1000),
    CONSTRAINT ck_promotion_activity_rules CHECK (jsonb_typeof(rules_json) = 'object')
);
CREATE INDEX IF NOT EXISTS idx_promotion_active ON cbos.promotion_activity (tenant_id, status, start_at, end_at);

CREATE TABLE IF NOT EXISTS cbos.promotion_hit_log (
    id             BIGSERIAL PRIMARY KEY,
    tenant_id      BIGINT NOT NULL,
    activity_id    BIGINT NOT NULL REFERENCES cbos.promotion_activity (id) ON DELETE CASCADE,
    order_id       BIGINT NOT NULL,
    discount_cents BIGINT NOT NULL DEFAULT 0,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_promotion_hit_order UNIQUE (tenant_id, order_id, activity_id),
    CONSTRAINT ck_promotion_hit_amount CHECK (discount_cents >= 0)
);
CREATE INDEX IF NOT EXISTS idx_promotion_hit_activity ON cbos.promotion_hit_log (tenant_id, activity_id, created_at DESC);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['promotion_activity', 'promotion_hit_log'] LOOP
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
