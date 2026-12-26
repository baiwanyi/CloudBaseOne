-- ============================================================================
-- 0020_notify_domain：通知域表（notify_template_config / notification_record）
-- 约定：模板按 (tenant_id, template_key) 唯一；通知记录按 (tenant_id, biz_key, template_key, recipient) 唯一保证业务幂等。
-- 安全：两表启用 ENABLE + FORCE RLS，策略按 current_setting('app.current_tenant', true)::bigint；
--       记录只存业务载荷与脱敏失败原因，不存模板密钥或完整通道凭据。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，策略先 DROP 后建。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.notify_template_config (
    id                   BIGSERIAL PRIMARY KEY,
    tenant_id            BIGINT NOT NULL,
    template_key         TEXT NOT NULL,
    title                TEXT NOT NULL DEFAULT '',
    channel              TEXT NOT NULL DEFAULT 'SUBSCRIBE',
    provider_template_id TEXT NULL,
    content              TEXT NOT NULL DEFAULT '',
    enabled              BOOLEAN NOT NULL DEFAULT TRUE,
    version              INTEGER NOT NULL DEFAULT 1,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_notify_template_key UNIQUE (tenant_id, template_key),
    CONSTRAINT ck_notify_template_key CHECK (template_key ~ '^[a-z0-9_.-]{2,64}$'),
    CONSTRAINT ck_notify_template_channel CHECK (channel IN ('SUBSCRIBE', 'IN_APP')),
    CONSTRAINT ck_notify_template_version CHECK (version >= 1)
);
CREATE INDEX IF NOT EXISTS idx_notify_template_tenant ON cbos.notify_template_config (tenant_id, enabled);

CREATE TABLE IF NOT EXISTS cbos.notification_record (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    biz_key      TEXT NOT NULL,
    template_key TEXT NOT NULL,
    recipient    TEXT NOT NULL,
    payload      JSONB NOT NULL DEFAULT '{}'::jsonb,
    status       TEXT NOT NULL DEFAULT 'PENDING',
    retry_count  INTEGER NOT NULL DEFAULT 0,
    last_error   TEXT NULL,
    sent_at      TIMESTAMPTZ NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_notification_record UNIQUE (tenant_id, biz_key, template_key, recipient),
    CONSTRAINT ck_notification_record_status CHECK (status IN ('PENDING', 'SENT', 'FAILED')),
    CONSTRAINT ck_notification_record_retry CHECK (retry_count >= 0),
    CONSTRAINT ck_notification_record_biz CHECK (biz_key ~ '^[A-Za-z0-9_.:-]{1,96}$'),
    CONSTRAINT ck_notification_record_recipient CHECK (recipient ~ '^[A-Za-z0-9_-]{1,64}$')
);
CREATE INDEX IF NOT EXISTS idx_notification_record_list ON cbos.notification_record (tenant_id, status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_notification_record_template ON cbos.notification_record (tenant_id, template_key);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['notify_template_config', 'notification_record'] LOOP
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
