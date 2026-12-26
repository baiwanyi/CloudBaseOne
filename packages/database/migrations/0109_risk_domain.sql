-- ============================================================================
-- 0058_risk_domain：风控规则与告警表
-- 约定：按指标、阈值与时间窗口配置规则，命中后产生告警或冻结动作；
--       待处理告警按 (tenant_id, rule_id, subject_type, subject_id) 唯一，避免同一风险重复告警。
-- 安全：两表启用 ENABLE + FORCE RLS 与 tenant_isolation；告警详情仅管理面可见。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.risk_rule (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL,
    code            TEXT NOT NULL,
    name            TEXT NOT NULL,
    metric          TEXT NOT NULL,
    threshold_value BIGINT NOT NULL,
    window_minutes  INTEGER NOT NULL DEFAULT 60,
    action          TEXT NOT NULL DEFAULT 'ALERT',
    status          SMALLINT NOT NULL DEFAULT 1,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_risk_rule UNIQUE (tenant_id, code),
    CONSTRAINT ck_risk_rule CHECK (
        code ~ '^[A-Za-z0-9_-]{2,64}$' AND name <> '' AND char_length(name) <= 128
        AND metric IN ('LOGIN_FAIL', 'REFUND_COUNT', 'ORDER_CANCEL')
        AND threshold_value > 0 AND window_minutes BETWEEN 1 AND 10080
        AND action IN ('ALERT', 'FREEZE') AND status IN (0, 1)
    )
);

CREATE TABLE IF NOT EXISTS cbos.risk_alert (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    rule_id      BIGINT NOT NULL REFERENCES cbos.risk_rule (id) ON DELETE CASCADE,
    subject_type TEXT NOT NULL,
    subject_id   BIGINT NOT NULL,
    detail_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
    status       SMALLINT NOT NULL DEFAULT 0,
    handled_by   TEXT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    handled_at   TIMESTAMPTZ NULL,
    CONSTRAINT ck_risk_alert CHECK (
        subject_type IN ('USER', 'CUSTOMER', 'STORE') AND status IN (0, 1)
    )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_risk_alert_pending
    ON cbos.risk_alert (tenant_id, rule_id, subject_type, subject_id) WHERE status = 0;
CREATE INDEX IF NOT EXISTS idx_risk_alert_queue ON cbos.risk_alert (tenant_id, status, created_at DESC);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['risk_rule', 'risk_alert'] LOOP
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
