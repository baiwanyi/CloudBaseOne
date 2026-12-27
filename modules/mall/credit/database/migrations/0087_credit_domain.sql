-- ============================================================================
-- 0037_credit_domain：租户积分计费域表（账户、发放批次、流水、消耗、加量包、单价目录、策略、迁移快照）
-- 约定：与顾客积分账本完全隔离；租户供款按 idempotency_key 唯一幂等；金额与单价（千分之一积分）列为 BIGINT，比率为千分位 INTEGER。
-- 安全：6 张租户表启用 ENABLE + FORCE RLS 与 tenant_isolation 策略；平台目录表（credit_pack、credit_price_catalog）无租户字段。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，策略先 DROP 后建；默认加量包与单价目录 ON CONFLICT DO NOTHING。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.credit_account (
    tenant_id  BIGINT PRIMARY KEY,
    available  BIGINT NOT NULL DEFAULT 0,
    frozen     BIGINT NOT NULL DEFAULT 0,
    version    INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_credit_account_frozen CHECK (frozen >= 0),
    CONSTRAINT ck_credit_account_version CHECK (version >= 1)
);

CREATE TABLE IF NOT EXISTS cbos.credit_grant (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL,
    source          TEXT NOT NULL,
    amount          BIGINT NOT NULL,
    remaining       BIGINT NOT NULL,
    expires_at      TIMESTAMPTZ NULL,
    idempotency_key TEXT NOT NULL,
    detail_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_credit_grant_idem UNIQUE (tenant_id, idempotency_key),
    CONSTRAINT ck_credit_grant_source CHECK (source IN ('SUBSCRIPTION', 'CAMPAIGN', 'PACK', 'COMPENSATION', 'MIGRATION')),
    CONSTRAINT ck_credit_grant_amount CHECK (amount > 0 AND remaining >= 0 AND remaining <= amount),
    CONSTRAINT ck_credit_grant_key CHECK (idempotency_key <> '' AND char_length(idempotency_key) <= 128),
    CONSTRAINT ck_credit_grant_detail CHECK (jsonb_typeof(detail_json) = 'object')
);
CREATE INDEX IF NOT EXISTS idx_credit_grant_priority ON cbos.credit_grant (tenant_id, expires_at ASC, id ASC);

CREATE TABLE IF NOT EXISTS cbos.credit_ledger (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL,
    grant_id        BIGINT NULL,
    delta           BIGINT NOT NULL,
    balance_after   BIGINT NOT NULL,
    event_type      TEXT NOT NULL,
    ref_id          TEXT NULL,
    idempotency_key TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_credit_ledger_idem UNIQUE (tenant_id, idempotency_key),
    CONSTRAINT ck_credit_ledger_event CHECK (event_type IN ('GRANT', 'RESERVE', 'COMMIT', 'RELEASE', 'ADJUST')),
    CONSTRAINT ck_credit_ledger_key CHECK (idempotency_key <> '' AND char_length(idempotency_key) <= 160)
);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_tenant_time ON cbos.credit_ledger (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.credit_consumption (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL,
    event_type      TEXT NOT NULL,
    units           INTEGER NOT NULL,
    unit_price_milli BIGINT NOT NULL,
    amount          BIGINT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'AUTH',
    ref_id          TEXT NULL,
    idempotency_key TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_credit_consumption_idem UNIQUE (tenant_id, idempotency_key),
    CONSTRAINT ck_credit_consumption_status CHECK (status IN ('AUTH', 'COMMIT', 'ROLLBACK')),
    CONSTRAINT ck_credit_consumption_units CHECK (units > 0 AND units <= 1000000),
    CONSTRAINT ck_credit_consumption_amount CHECK (amount >= 0 AND unit_price_milli >= 0),
    CONSTRAINT ck_credit_consumption_key CHECK (idempotency_key <> '' AND char_length(idempotency_key) <= 128)
);
CREATE INDEX IF NOT EXISTS idx_credit_consumption_tenant_status
    ON cbos.credit_consumption (tenant_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.tenant_credit_policy (
    tenant_id              BIGINT PRIMARY KEY,
    enabled                BOOLEAN NOT NULL DEFAULT TRUE,
    shortfall_strategy     TEXT NOT NULL DEFAULT 'STRICT',
    overdraft_limit        BIGINT NOT NULL DEFAULT 0,
    alert_thresholds       JSONB NOT NULL DEFAULT '[80, 50, 20]'::jsonb,
    price_multipliers_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_tenant_credit_policy_strategy CHECK (shortfall_strategy IN ('STRICT', 'DEGRADED', 'GRACE')),
    CONSTRAINT ck_tenant_credit_policy_limit CHECK (overdraft_limit >= 0 AND overdraft_limit <= 100000000),
    CONSTRAINT ck_tenant_credit_policy_alert CHECK (jsonb_typeof(alert_thresholds) = 'array'),
    CONSTRAINT ck_tenant_credit_policy_mult CHECK (jsonb_typeof(price_multipliers_json) = 'object')
);

CREATE TABLE IF NOT EXISTS cbos.credit_migration_snapshot (
    id            BIGSERIAL PRIMARY KEY,
    tenant_id     BIGINT NOT NULL,
    snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    applied_at    TIMESTAMPTZ NULL,
    CONSTRAINT uq_credit_migration_snapshot UNIQUE (tenant_id),
    CONSTRAINT ck_credit_migration_snapshot CHECK (jsonb_typeof(snapshot_json) = 'object')
);

CREATE TABLE IF NOT EXISTS cbos.credit_pack (
    id            BIGSERIAL PRIMARY KEY,
    code          TEXT NOT NULL,
    name          TEXT NOT NULL DEFAULT '',
    amount        BIGINT NOT NULL,
    price_cents   BIGINT NOT NULL,
    validity_days INTEGER NOT NULL DEFAULT 30,
    min_tier      TEXT NOT NULL DEFAULT '',
    status        SMALLINT NOT NULL DEFAULT 1,
    CONSTRAINT uq_credit_pack_code UNIQUE (code),
    CONSTRAINT ck_credit_pack_amount CHECK (amount > 0),
    CONSTRAINT ck_credit_pack_price CHECK (price_cents >= 0),
    CONSTRAINT ck_credit_pack_validity CHECK (validity_days BETWEEN 1 AND 3650),
    CONSTRAINT ck_credit_pack_status CHECK (status IN (0, 1))
);

CREATE TABLE IF NOT EXISTS cbos.credit_price_catalog (
    id                BIGSERIAL PRIMARY KEY,
    event_type        TEXT NOT NULL,
    base_credits           BIGINT NOT NULL,
    complexity_factor_milli INTEGER NOT NULL DEFAULT 1000,
    status            SMALLINT NOT NULL DEFAULT 1,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_credit_price_event UNIQUE (event_type),
    CONSTRAINT ck_credit_price_event CHECK (event_type ~ '^[a-z][a-z0-9_]{1,63}$'),
    CONSTRAINT ck_credit_price_base CHECK (base_credits >= 0),
    CONSTRAINT ck_credit_price_factor CHECK (complexity_factor_milli BETWEEN 1 AND 100000),
    CONSTRAINT ck_credit_price_status CHECK (status IN (0, 1))
);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'credit_account', 'credit_grant', 'credit_ledger',
        'credit_consumption', 'tenant_credit_policy', 'credit_migration_snapshot'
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

INSERT INTO cbos.credit_pack (code, name, amount, price_cents, validity_days, min_tier, status)
VALUES
    ('pack_1000', '1,000 积分加量包', 1000, 5000, 30, 'personal', 1),
    ('pack_5000', '5,000 积分加量包', 5000, 20000, 30, 'standard', 1),
    ('pack_10000', '10,000 积分加量包', 10000, 35000, 30, 'professional', 1),
    ('pack_50000', '50,000 积分加量包', 50000, 150000, 30, 'professional', 1)
ON CONFLICT (code) DO NOTHING;

INSERT INTO cbos.credit_price_catalog (event_type, base_credits, complexity_factor_milli, status)
VALUES
    ('order_create', 1, 1000, 1),
    ('ai_message', 1, 1000, 1),
    ('image_generate', 100, 1000, 1),
    ('export', 1, 1000, 1)
ON CONFLICT (event_type) DO NOTHING;
