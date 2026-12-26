-- ============================================================================
-- 0060_scene_engagement：场景访问日志、每日统计、小程序码注册表与商户档案
-- 约定：访问日志只保存脱敏 visitor_key（调用方哈希），不落 openid/手机号原文；
--       每日统计按 (tenant_id, stat_date, scene_code) 幂等累计，不存重复明细。
-- 安全：四表启用 ENABLE + FORCE RLS 与 tenant_isolation；商户档案仅管理面读写。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.scene_visit_log (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    scene_code  TEXT NOT NULL,
    visitor_key TEXT NOT NULL,
    store_id    BIGINT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_scene_visit CHECK (
        scene_code ~ '^[A-Za-z0-9_-]{4,32}$' AND visitor_key ~ '^[A-Za-z0-9_-]{8,64}$'
    )
);
CREATE INDEX IF NOT EXISTS idx_scene_visit_lookup ON cbos.scene_visit_log (tenant_id, scene_code, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.scene_daily_stats (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    stat_date   DATE NOT NULL,
    scene_code  TEXT NOT NULL,
    visit_count BIGINT NOT NULL DEFAULT 0,
    order_count BIGINT NOT NULL DEFAULT 0,
    amount_cents BIGINT NOT NULL DEFAULT 0,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_scene_daily_stats UNIQUE (tenant_id, stat_date, scene_code),
    CONSTRAINT ck_scene_daily_stats CHECK (visit_count >= 0 AND order_count >= 0 AND amount_cents >= 0)
);

CREATE TABLE IF NOT EXISTS cbos.mini_program_code (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    scene_code TEXT NOT NULL,
    code_type  TEXT NOT NULL,
    biz_id     BIGINT NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_mini_program_code UNIQUE (tenant_id, scene_code),
    CONSTRAINT ck_mini_program_code CHECK (
        scene_code ~ '^[A-Za-z0-9_-]{4,32}$'
        AND code_type IN ('MERCHANT_HOME', 'CUSTOMER_QUOTE', 'AGENT_SCENE', 'COLLECTION', 'MALL')
        AND status IN (0, 1)
    )
);

CREATE TABLE IF NOT EXISTS cbos.merchant_profile (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    store_id   BIGINT NOT NULL,
    name       TEXT NOT NULL,
    intro      TEXT NOT NULL DEFAULT '',
    logo       TEXT NULL,
    phone      TEXT NULL,
    address    TEXT NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_merchant_profile_store UNIQUE (tenant_id, store_id),
    CONSTRAINT ck_merchant_profile CHECK (name <> '' AND char_length(name) <= 128 AND status IN (0, 1))
);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['scene_visit_log', 'scene_daily_stats', 'mini_program_code', 'merchant_profile'] LOOP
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
