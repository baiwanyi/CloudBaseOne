-- ============================================================================
-- 0014_member_domain：会员域表（customer / 等级 / 成长值·积分·储值三条独立账本 / 隐私同意）
-- 约定：会员按 (tenant_id, openid) 唯一；成长值、积分、储值三条账本分表记录，不共用字段；
--       储值分本金 balance_cents 与赠送 bonus_balance_cents，资金相关字段统一整数分。
-- 安全：客户手机号等敏感字段由应用层加密/脱敏后存放（phone 列为密文）；
--       全部表启用 ENABLE + FORCE RLS，策略按 current_setting('app.current_tenant', true)::bigint。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，策略与唯一索引先判断/先删后建。
-- ============================================================================

-- 会员主体
CREATE TABLE IF NOT EXISTS cbos.customer (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    openid     TEXT NOT NULL,
    union_id   TEXT NULL,
    nickname   TEXT NOT NULL DEFAULT '',
    avatar     TEXT NULL,
    phone      TEXT NULL,
    birthday   DATE NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_customer_openid UNIQUE (tenant_id, openid),
    CONSTRAINT ck_customer_status CHECK (status IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_customer_tenant_status ON cbos.customer (tenant_id, status, created_at DESC);

-- 等级配置（阈值/折扣率/积分倍率由运营配置，当前不内置默认值）
CREATE TABLE IF NOT EXISTS cbos.member_level (
    id            BIGSERIAL PRIMARY KEY,
    tenant_id     BIGINT NOT NULL,
    code          TEXT NOT NULL,
    name          TEXT NOT NULL,
    threshold     BIGINT NOT NULL DEFAULT 0,
    discount_rate NUMERIC(5, 4) NOT NULL DEFAULT 1,
    point_rate    NUMERIC(5, 4) NOT NULL DEFAULT 1,
    sort          INTEGER NOT NULL DEFAULT 0,
    status        SMALLINT NOT NULL DEFAULT 1,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_member_level_code UNIQUE (tenant_id, code),
    CONSTRAINT ck_member_level_status CHECK (status IN (0, 1)),
    CONSTRAINT ck_member_level_threshold CHECK (threshold >= 0),
    CONSTRAINT ck_member_level_discount CHECK (discount_rate >= 0 AND discount_rate <= 1),
    CONSTRAINT ck_member_level_point CHECK (point_rate >= 0)
);
CREATE INDEX IF NOT EXISTS idx_member_level_sort ON cbos.member_level (tenant_id, sort, id);

-- 成长值流水（不存余额快照，before/after 取上一条流水续算）
CREATE TABLE IF NOT EXISTS cbos.member_growth_log (
    id            BIGSERIAL PRIMARY KEY,
    tenant_id     BIGINT NOT NULL,
    customer_id   BIGINT NOT NULL REFERENCES cbos.customer (id) ON DELETE CASCADE,
    order_id      BIGINT NULL,
    refund_no     TEXT NULL,
    type          TEXT NOT NULL,
    change_amount BIGINT NOT NULL,
    before_amount BIGINT NOT NULL,
    after_amount  BIGINT NOT NULL,
    operator      TEXT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_member_growth_type CHECK (type IN ('EARN', 'REFUND_REVERSE', 'ADJUST')),
    CONSTRAINT ck_member_growth_after CHECK (after_amount >= 0)
);
CREATE INDEX IF NOT EXISTS idx_member_growth_customer ON cbos.member_growth_log (tenant_id, customer_id, created_at DESC, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_member_growth_order
    ON cbos.member_growth_log (tenant_id, customer_id, order_id, type, COALESCE(refund_no, ''))
    WHERE order_id IS NOT NULL;

-- 积分流水
CREATE TABLE IF NOT EXISTS cbos.member_point_log (
    id            BIGSERIAL PRIMARY KEY,
    tenant_id     BIGINT NOT NULL,
    customer_id   BIGINT NOT NULL REFERENCES cbos.customer (id) ON DELETE CASCADE,
    order_id      BIGINT NULL,
    refund_no     TEXT NULL,
    type          TEXT NOT NULL,
    change_amount BIGINT NOT NULL,
    before_amount BIGINT NOT NULL,
    after_amount  BIGINT NOT NULL,
    valid_until   TIMESTAMPTZ NULL,
    operator      TEXT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_member_point_type CHECK (type IN ('EARN', 'USE', 'EXPIRE', 'REFUND_REVERSE', 'ADJUST')),
    CONSTRAINT ck_member_point_after CHECK (after_amount >= 0)
);
CREATE INDEX IF NOT EXISTS idx_member_point_customer ON cbos.member_point_log (tenant_id, customer_id, created_at DESC, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_member_point_order
    ON cbos.member_point_log (tenant_id, customer_id, order_id, type, COALESCE(refund_no, ''))
    WHERE order_id IS NOT NULL;

-- 储值余额快照（本金 + 赠送，version 乐观锁）
CREATE TABLE IF NOT EXISTS cbos.member_wallet (
    id                  BIGSERIAL PRIMARY KEY,
    tenant_id           BIGINT NOT NULL,
    customer_id         BIGINT NOT NULL REFERENCES cbos.customer (id) ON DELETE CASCADE,
    balance_cents       BIGINT NOT NULL DEFAULT 0,
    bonus_balance_cents BIGINT NOT NULL DEFAULT 0,
    version             INTEGER NOT NULL DEFAULT 1,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_member_wallet_customer UNIQUE (tenant_id, customer_id),
    CONSTRAINT ck_member_wallet_balance CHECK (balance_cents >= 0),
    CONSTRAINT ck_member_wallet_bonus CHECK (bonus_balance_cents >= 0),
    CONSTRAINT ck_member_wallet_version CHECK (version >= 1)
);

-- 储值账本流水（本金与赠送分别记录变动前后值）
CREATE TABLE IF NOT EXISTS cbos.member_wallet_ledger (
    id                     BIGSERIAL PRIMARY KEY,
    tenant_id              BIGINT NOT NULL,
    customer_id            BIGINT NOT NULL REFERENCES cbos.customer (id) ON DELETE CASCADE,
    order_id               BIGINT NULL,
    refund_no              TEXT NULL,
    type                   TEXT NOT NULL,
    amount_cents           BIGINT NOT NULL,
    bonus_amount_cents     BIGINT NOT NULL DEFAULT 0,
    before_balance_cents   BIGINT NOT NULL,
    after_balance_cents    BIGINT NOT NULL,
    before_bonus_cents     BIGINT NOT NULL,
    after_bonus_cents      BIGINT NOT NULL,
    operator               TEXT NULL,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_member_wallet_ledger_type CHECK (type IN ('RECHARGE', 'CONSUME', 'REFUND', 'BONUS', 'ADJUST', 'REVERSE')),
    CONSTRAINT ck_member_wallet_ledger_after
        CHECK (after_balance_cents >= 0 AND after_bonus_cents >= 0)
);
CREATE INDEX IF NOT EXISTS idx_member_wallet_ledger_customer
    ON cbos.member_wallet_ledger (tenant_id, customer_id, created_at DESC, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_member_wallet_ledger_order
    ON cbos.member_wallet_ledger (tenant_id, customer_id, order_id, type, COALESCE(refund_no, ''))
    WHERE order_id IS NOT NULL;

-- 隐私同意记录
CREATE TABLE IF NOT EXISTS cbos.member_consent (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    customer_id  BIGINT NOT NULL REFERENCES cbos.customer (id) ON DELETE CASCADE,
    consent_type TEXT NOT NULL,
    version      TEXT NOT NULL,
    agreed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at   TIMESTAMPTZ NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_member_consent UNIQUE (tenant_id, customer_id, consent_type, version)
);

-- 租户隔离：全部会员域表启用 ENABLE + FORCE RLS
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'customer', 'member_level', 'member_growth_log', 'member_point_log',
        'member_wallet', 'member_wallet_ledger', 'member_consent'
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
