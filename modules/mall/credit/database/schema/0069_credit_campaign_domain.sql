-- ============================================================================
-- 0069_credit_campaign_domain：积分活动与领取记录
-- 约定：本期仅支持 DAILY_LOGIN 每日登录活动；领取按 (tenant_id, campaign_id, customer_id, claim_date) 幂等；
--       发放走 credit_grant(source='CAMPAIGN')，与租户积分账本独立记账。
-- 安全：两表启用 ENABLE + FORCE RLS 与 tenant_isolation；积分发放由服务端重算。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.credit_campaign (
    id             BIGSERIAL PRIMARY KEY,
    tenant_id      BIGINT NOT NULL,
    code           TEXT NOT NULL,
    name           TEXT NOT NULL,
    type           TEXT NOT NULL DEFAULT 'DAILY_LOGIN',
    reward_credits BIGINT NOT NULL,
    daily_limit    INTEGER NOT NULL DEFAULT 1000,
    status         SMALLINT NOT NULL DEFAULT 1,
    start_at       TIMESTAMPTZ NOT NULL,
    end_at         TIMESTAMPTZ NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_credit_campaign UNIQUE (tenant_id, code),
    CONSTRAINT ck_credit_campaign CHECK (
        code ~ '^[A-Za-z0-9_-]{2,32}$' AND name <> '' AND char_length(name) <= 64
        AND type = 'DAILY_LOGIN' AND reward_credits > 0 AND reward_credits <= 1000000
        AND daily_limit > 0 AND daily_limit <= 1000000 AND status IN (0, 1) AND start_at < end_at
    )
);

CREATE TABLE IF NOT EXISTS cbos.credit_campaign_claim (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    campaign_id BIGINT NOT NULL REFERENCES cbos.credit_campaign (id) ON DELETE CASCADE,
    customer_id BIGINT NOT NULL,
    claim_date  DATE NOT NULL,
    amount      BIGINT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_credit_campaign_claim UNIQUE (tenant_id, campaign_id, customer_id, claim_date),
    CONSTRAINT ck_credit_campaign_claim CHECK (amount > 0)
);
CREATE INDEX IF NOT EXISTS idx_credit_campaign_claim_day ON cbos.credit_campaign_claim (tenant_id, campaign_id, claim_date);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['credit_campaign', 'credit_campaign_claim'] LOOP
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
