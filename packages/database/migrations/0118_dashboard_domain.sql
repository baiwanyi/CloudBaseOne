-- ============================================================================
-- 0067_dashboard_domain：经营日聚合、预估快照、分析告警与偏差原因
-- 约定：日聚合按 (tenant_id, stat_date, channel, store_id) 唯一，支持幂等重算；
--       预估按 (tenant_id, forecast_date, horizon_days) 唯一，偏差原因关联预估快照。
-- 安全：四表启用 ENABLE + FORCE RLS 与 tenant_isolation；统计与预估仅管理面读取。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.daily_stats (
    id                BIGSERIAL PRIMARY KEY,
    tenant_id         BIGINT NOT NULL,
    stat_date         DATE NOT NULL,
    channel           TEXT NOT NULL,
    store_id          BIGINT NULL,
    order_count       INTEGER NOT NULL DEFAULT 0,
    paid_amount_cents BIGINT NOT NULL DEFAULT 0,
    refund_cents      BIGINT NOT NULL DEFAULT 0,
    new_customers     INTEGER NOT NULL DEFAULT 0,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_daily_stats UNIQUE (tenant_id, stat_date, channel, store_id),
    CONSTRAINT ck_daily_stats CHECK (
        channel IN ('POS', 'DELIVERY', 'MALL', 'COLLECTION')
        AND order_count >= 0 AND paid_amount_cents >= 0 AND refund_cents >= 0 AND new_customers >= 0
    )
);
CREATE INDEX IF NOT EXISTS idx_daily_stats_date ON cbos.daily_stats (tenant_id, stat_date DESC);

CREATE TABLE IF NOT EXISTS cbos.forecast_snapshot (
    id                    BIGSERIAL PRIMARY KEY,
    tenant_id             BIGINT NOT NULL,
    forecast_date         DATE NOT NULL,
    horizon_days          INTEGER NOT NULL,
    predicted_amount_cents BIGINT NOT NULL,
    actual_amount_cents   BIGINT NULL,
    model_version         TEXT NOT NULL DEFAULT 'moving_avg_7d',
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_forecast_snapshot UNIQUE (tenant_id, forecast_date, horizon_days),
    CONSTRAINT ck_forecast_snapshot CHECK (
        horizon_days BETWEEN 1 AND 30 AND predicted_amount_cents >= 0
        AND (actual_amount_cents IS NULL OR actual_amount_cents >= 0)
    )
);

CREATE TABLE IF NOT EXISTS cbos.analysis_alert (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    alert_type  TEXT NOT NULL,
    severity    TEXT NOT NULL,
    message     TEXT NOT NULL,
    status      SMALLINT NOT NULL DEFAULT 0,
    handled_by  TEXT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    handled_at  TIMESTAMPTZ NULL,
    CONSTRAINT ck_analysis_alert CHECK (
        alert_type IN ('SALES_DROP', 'FORECAST_DEVIATION', 'STOCK_HEALTH', 'REFUND_SPIKE')
        AND severity IN ('INFO', 'WARN', 'CRITICAL') AND status IN (0, 1)
        AND message <> '' AND char_length(message) <= 512
    )
);
CREATE INDEX IF NOT EXISTS idx_analysis_alert_queue ON cbos.analysis_alert (tenant_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.forecast_deviation_reason (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    forecast_id  BIGINT NOT NULL REFERENCES cbos.forecast_snapshot (id) ON DELETE CASCADE,
    reason       TEXT NOT NULL,
    created_by   TEXT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_forecast_deviation CHECK (reason <> '' AND char_length(reason) <= 512)
);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['daily_stats', 'forecast_snapshot', 'analysis_alert', 'forecast_deviation_reason'] LOOP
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
