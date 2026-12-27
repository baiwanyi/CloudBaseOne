-- ============================================================================
-- 0001_payment_domain：支付体系表（支付单 / 回调事件 / 退款单 / 对账 / 商户配置）
--
-- 建模约定：全部表以 tenant_id 隔离；金额统一使用整数分，密钥与完整卡号不入库。
-- 幂等权威：payment(out_trade_no/transaction_id)、refund(refund_no)、callback_event(event_id) 唯一索引。
-- 安全：全部 IF NOT EXISTS；RLS 策略以 DROP POLICY IF EXISTS 后重建。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.payment (
    id                BIGSERIAL PRIMARY KEY,
    tenant_id         BIGINT NOT NULL,
    order_id          BIGINT NOT NULL,
    order_no          TEXT NOT NULL,
    channel           TEXT NOT NULL DEFAULT 'WECHAT',
    access_mode       TEXT NOT NULL DEFAULT 'MP_MERCHANT',
    out_trade_no      TEXT NOT NULL,
    transaction_id    TEXT NULL,
    amount_cents      BIGINT NOT NULL DEFAULT 0,
    status            TEXT NOT NULL DEFAULT 'PENDING',
    raw_callback_hash TEXT NULL,
    paid_at           TIMESTAMPTZ NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_payment_out_trade_no UNIQUE (tenant_id, out_trade_no),
    CONSTRAINT uq_payment_transaction_id UNIQUE (tenant_id, transaction_id),
    CONSTRAINT ck_payment_channel CHECK (channel IN ('WECHAT', 'ALIPAY')),
    CONSTRAINT ck_payment_status CHECK (status IN ('PENDING', 'PAYING', 'PAID', 'CLOSED', 'REFUNDED', 'MANUAL_REVIEW'))
);
CREATE INDEX IF NOT EXISTS idx_payment_order ON cbos.payment (tenant_id, order_id);
CREATE INDEX IF NOT EXISTS idx_payment_status_created ON cbos.payment (tenant_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.callback_event (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    provider     TEXT NOT NULL,
    event_id     TEXT NOT NULL,
    out_trade_no TEXT NOT NULL,
    event_type   TEXT NOT NULL,
    raw_hash     TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'PROCESSED',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_callback_event UNIQUE (tenant_id, provider, event_id, out_trade_no)
);
CREATE INDEX IF NOT EXISTS idx_callback_event_out_trade_no ON cbos.callback_event (tenant_id, out_trade_no);

CREATE TABLE IF NOT EXISTS cbos.refund (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    order_id     BIGINT NOT NULL,
    from_status  SMALLINT NULL,
    payment_id   BIGINT NOT NULL REFERENCES cbos.payment (id) ON DELETE RESTRICT,
    refund_no    TEXT NOT NULL,
    amount_cents BIGINT NOT NULL DEFAULT 0,
    reason       TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'APPLY',
    apply_by     TEXT NULL,
    audit_by     TEXT NULL,
    audited_at   TIMESTAMPTZ NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    refunded_at  TIMESTAMPTZ NULL,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_refund_no UNIQUE (tenant_id, refund_no),
    CONSTRAINT ck_refund_status CHECK (status IN ('APPLY', 'AUDITED', 'SUCCESS', 'FAILED')),
    CONSTRAINT ck_refund_from_status CHECK (from_status IS NULL OR from_status BETWEEN 1 AND 7)
);
CREATE INDEX IF NOT EXISTS idx_refund_order ON cbos.refund (tenant_id, order_id);
CREATE INDEX IF NOT EXISTS idx_refund_payment ON cbos.refund (tenant_id, payment_id);

CREATE TABLE IF NOT EXISTS cbos.reconciliation_log (
    id                   BIGSERIAL PRIMARY KEY,
    tenant_id            BIGINT NOT NULL,
    date                 TEXT NOT NULL,
    channel              TEXT NOT NULL DEFAULT 'WECHAT',
    order_no             TEXT NOT NULL,
    gateway_amount_cents BIGINT NOT NULL DEFAULT 0,
    local_amount_cents   BIGINT NOT NULL DEFAULT 0,
    diff_type            TEXT NOT NULL DEFAULT 'AMOUNT_MISMATCH',
    status               TEXT NOT NULL DEFAULT 'OPEN',
    resolved_at          TIMESTAMPTZ NULL,
    resolved_by          TEXT NULL,
    note                 TEXT NULL,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_reconciliation_status CHECK (status IN ('OPEN', 'RESOLVED', 'IGNORED'))
);
CREATE INDEX IF NOT EXISTS idx_reconciliation_log_date ON cbos.reconciliation_log (tenant_id, date, status);

CREATE TABLE IF NOT EXISTS cbos.tenant_payment_config (
    tenant_id         BIGINT PRIMARY KEY,
    access_mode       TEXT NOT NULL DEFAULT 'MP_MERCHANT',
    mch_id_masked     TEXT NULL,
    bank_card_last4   TEXT NULL,
    bank_name         TEXT NULL,
    settlement_status TEXT NOT NULL DEFAULT 'PENDING_VERIFY',
    authorized_at     TIMESTAMPTZ NULL,
    updated_by        TEXT NULL,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_tenant_payment_config_mode CHECK (access_mode IN ('MP_MERCHANT', 'TENANT_MP_AUTH', 'OWN_MCH'))
);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'payment', 'callback_event', 'refund', 'reconciliation_log', 'tenant_payment_config'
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
