-- ============================================================================
-- 0022_logistics_domain：物流域表（logistics_account / delivery / print_record）
-- 约定：物流账号凭证仅存密文；运单按 (tenant_id, waybill_no) 与 (tenant_id, flash_order_no) 部分唯一。
-- 安全：三表启用 ENABLE + FORCE RLS，策略按 current_setting('app.current_tenant', true)::bigint；
--       API 不返回 encrypted_credential；运单状态限定唯一枚举集合。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，策略先 DROP 后建。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.logistics_account (
    id                   BIGSERIAL PRIMARY KEY,
    tenant_id            BIGINT NOT NULL,
    provider             TEXT NOT NULL,
    courier_code         TEXT NOT NULL DEFAULT '',
    account_no           TEXT NOT NULL,
    encrypted_credential TEXT NOT NULL,
    status               SMALLINT NOT NULL DEFAULT 1,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_logistics_account UNIQUE (tenant_id, provider, courier_code, account_no),
    CONSTRAINT ck_logistics_account_provider CHECK (provider IN ('WECHAT_EXPRESS', 'WECHAT_FLASH')),
    CONSTRAINT ck_logistics_account_status CHECK (status IN (0, 1)),
    CONSTRAINT ck_logistics_account_no CHECK (account_no <> '' AND char_length(account_no) <= 128),
    CONSTRAINT ck_logistics_account_credential CHECK (encrypted_credential <> '' AND char_length(encrypted_credential) <= 4096)
);
CREATE INDEX IF NOT EXISTS idx_logistics_account_tenant ON cbos.logistics_account (tenant_id, provider, status);

CREATE TABLE IF NOT EXISTS cbos.delivery (
    id               BIGSERIAL PRIMARY KEY,
    tenant_id        BIGINT NOT NULL,
    order_id         BIGINT NOT NULL,
    store_id         BIGINT NULL,
    fulfillment_type TEXT NOT NULL DEFAULT 'EXPRESS',
    provider         TEXT NOT NULL,
    waybill_no       TEXT NULL,
    flash_order_no   TEXT NULL,
    courier_code     TEXT NULL,
    status           TEXT NOT NULL,
    tracking_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_delivery_type CHECK (fulfillment_type IN ('EXPRESS', 'INSTANT', 'PICKUP', 'DINE_IN')),
    CONSTRAINT ck_delivery_provider CHECK (provider IN ('WECHAT_EXPRESS', 'WECHAT_FLASH')),
    CONSTRAINT ck_delivery_status CHECK (status IN (
        'CREATED', 'PRINTED', 'PICKED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED', 'REORDERED',
        'PRE_ORDER', 'WAITING_ACCEPT', 'ACCEPTED', 'DELIVERING', 'FINISHED', 'EXCEPTION', 'RETURN_CONFIRMED'
    ))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_waybill ON cbos.delivery (tenant_id, waybill_no) WHERE waybill_no IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_flash ON cbos.delivery (tenant_id, flash_order_no) WHERE flash_order_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_delivery_order ON cbos.delivery (tenant_id, order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.print_record (
    id             BIGSERIAL PRIMARY KEY,
    tenant_id      BIGINT NOT NULL,
    waybill_no     TEXT NOT NULL,
    print_size     TEXT NOT NULL,
    print_template TEXT NOT NULL DEFAULT '',
    operator_id    TEXT NULL,
    status         TEXT NOT NULL DEFAULT 'SUCCESS',
    printed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    batch_id       TEXT NULL,
    CONSTRAINT ck_print_record_size CHECK (print_size IN ('76x130', '100x150', 'A4')),
    CONSTRAINT ck_print_record_status CHECK (status IN ('SUCCESS', 'FAILED'))
);
CREATE INDEX IF NOT EXISTS idx_print_record_lookup ON cbos.print_record (tenant_id, waybill_no, printed_at DESC);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['logistics_account', 'delivery', 'print_record'] LOOP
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
