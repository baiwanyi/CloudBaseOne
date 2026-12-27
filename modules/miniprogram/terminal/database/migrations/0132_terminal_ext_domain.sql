-- ============================================================================
-- 0081_terminal_ext_domain：外向屏绑定、离线补录、分级同步与外卖手工录入
-- 约定：离线补录以 client_event_id 幂等；同步分强一致/可延迟/只读三级；
--       外卖手工订单按 (tenant_id, channel_code, external_order_no) 幂等。
-- 安全：四表启用 ENABLE + FORCE RLS 与 tenant_isolation；外向屏匿名 token 不落 openid/手机号。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.display_bind (
    id               BIGSERIAL PRIMARY KEY,
    tenant_id        BIGINT NOT NULL,
    store_id         BIGINT NOT NULL,
    anonymous_token  TEXT NOT NULL,
    status           SMALLINT NOT NULL DEFAULT 1,
    state_json       JSONB NOT NULL DEFAULT '{"state":"IDLE"}'::jsonb,
    version          INTEGER NOT NULL DEFAULT 1,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_display_bind UNIQUE (tenant_id, store_id),
    CONSTRAINT ck_display_bind CHECK (anonymous_token <> '' AND status IN (0, 1) AND version >= 1)
);

CREATE TABLE IF NOT EXISTS cbos.offline_draft (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL,
    client_event_id TEXT NOT NULL,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    status          SMALLINT NOT NULL DEFAULT 0,
    error_reason    TEXT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at     TIMESTAMPTZ NULL,
    CONSTRAINT uq_offline_draft UNIQUE (tenant_id, client_event_id),
    CONSTRAINT ck_offline_draft CHECK (client_event_id <> '' AND status IN (0, 1, 2))
);
CREATE INDEX IF NOT EXISTS idx_offline_draft_queue ON cbos.offline_draft (tenant_id, status, created_at ASC);

CREATE TABLE IF NOT EXISTS cbos.sync_event (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id   BIGINT NOT NULL,
    sync_level  TEXT NOT NULL,
    payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    status      SMALLINT NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_sync_event CHECK (
        entity_type IN ('ORDER', 'PRODUCT', 'STOCK', 'MEMBER', 'PRICE')
        AND sync_level IN ('STRONG', 'DELAYED', 'READONLY') AND status IN (0, 1, 2)
    )
);
CREATE INDEX IF NOT EXISTS idx_sync_event_queue ON cbos.sync_event (tenant_id, status, created_at ASC);

CREATE TABLE IF NOT EXISTS cbos.takeout_order (
    id                BIGSERIAL PRIMARY KEY,
    tenant_id         BIGINT NOT NULL,
    channel_code      TEXT NOT NULL,
    external_order_no TEXT NOT NULL,
    amount_cents      BIGINT NOT NULL,
    status            TEXT NOT NULL DEFAULT 'IMPORTED',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_takeout_order UNIQUE (tenant_id, channel_code, external_order_no),
    CONSTRAINT ck_takeout_order CHECK (amount_cents >= 0 AND status IN ('IMPORTED', 'PAID', 'REFUNDED', 'RECONCILED'))
);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['display_bind', 'offline_draft', 'sync_event', 'takeout_order'] LOOP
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
