-- ============================================================================
-- 0062_agent_domain：代理商主体、等级、团队关系、计佣与提现审核
-- 约定：佣金比例统一用千分比整数 commission_rate_milli；计佣以 (tenant_id, order_id, agent_id) 幂等；
--       订单取消/退款冲正佣金，提现审核人与申请人不得为同一账号。
-- 安全：六表启用 ENABLE + FORCE RLS 与 tenant_isolation；资金相关写操作均事务内完成。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.agent_level (
    id                    BIGSERIAL PRIMARY KEY,
    tenant_id             BIGINT NOT NULL,
    code                  TEXT NOT NULL,
    name                  TEXT NOT NULL,
    min_sales_cents       BIGINT NOT NULL DEFAULT 0,
    commission_rate_milli INTEGER NOT NULL DEFAULT 0,
    status                SMALLINT NOT NULL DEFAULT 1,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_agent_level UNIQUE (tenant_id, code),
    CONSTRAINT ck_agent_level CHECK (
        code ~ '^[A-Za-z0-9_-]{2,32}$' AND name <> '' AND min_sales_cents >= 0
        AND commission_rate_milli BETWEEN 0 AND 1000 AND status IN (0, 1)
    )
);

CREATE TABLE IF NOT EXISTS cbos.agent (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    agent_no   TEXT NOT NULL,
    name       TEXT NOT NULL,
    phone      TEXT NULL,
    level_id   BIGINT NULL REFERENCES cbos.agent_level (id) ON DELETE SET NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_agent_no UNIQUE (tenant_id, agent_no),
    CONSTRAINT ck_agent CHECK (agent_no ~ '^[A-Za-z0-9_-]{2,32}$' AND name <> '' AND status IN (0, 1))
);

CREATE TABLE IF NOT EXISTS cbos.agent_team_relation (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL,
    parent_agent_id BIGINT NOT NULL REFERENCES cbos.agent (id) ON DELETE CASCADE,
    child_agent_id  BIGINT NOT NULL REFERENCES cbos.agent (id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_agent_team UNIQUE (tenant_id, parent_agent_id, child_agent_id),
    CONSTRAINT ck_agent_team CHECK (parent_agent_id <> child_agent_id)
);

CREATE TABLE IF NOT EXISTS cbos.agent_commission (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL,
    agent_id        BIGINT NOT NULL REFERENCES cbos.agent (id) ON DELETE RESTRICT,
    order_id        BIGINT NOT NULL,
    amount_cents    BIGINT NOT NULL,
    rate_milli      INTEGER NOT NULL,
    commission_cents BIGINT NOT NULL,
    status          SMALLINT NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_agent_commission UNIQUE (tenant_id, order_id, agent_id),
    CONSTRAINT ck_agent_commission CHECK (
        amount_cents >= 0 AND rate_milli BETWEEN 0 AND 1000 AND commission_cents >= 0 AND status IN (0, 1, 2)
    )
);
CREATE INDEX IF NOT EXISTS idx_agent_commission_agent ON cbos.agent_commission (tenant_id, agent_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.agent_withdraw (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL,
    agent_id        BIGINT NOT NULL REFERENCES cbos.agent (id) ON DELETE RESTRICT,
    amount_cents    BIGINT NOT NULL,
    status          SMALLINT NOT NULL DEFAULT 0,
    apply_by        TEXT NULL,
    audit_by        TEXT NULL,
    audit_diff_json JSONB NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    audited_at      TIMESTAMPTZ NULL,
    CONSTRAINT ck_agent_withdraw CHECK (
        amount_cents > 0 AND status IN (0, 1, 2) AND (audit_by IS NULL OR audit_by IS DISTINCT FROM apply_by)
    )
);
CREATE INDEX IF NOT EXISTS idx_agent_withdraw_queue ON cbos.agent_withdraw (tenant_id, status, created_at DESC);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'agent_level', 'agent', 'agent_team_relation', 'agent_commission', 'agent_withdraw'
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
