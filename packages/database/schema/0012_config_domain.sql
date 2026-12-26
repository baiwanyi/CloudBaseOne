-- ============================================================================
-- 0012_config_domain：系统配置域表（system_config / system_config_history）
-- 约定：配置键租户内唯一；version 为乐观锁；secret 值由应用层 AES-256-GCM 加密后存入 config_value。
-- 安全：两表启用 ENABLE + FORCE RLS，策略按 current_setting('app.current_tenant', true)::bigint；
--       键名与分组仅允许小写字母开头的小写字母/数字/下划线，避免非法键与注入。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，策略先 DROP 后建。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.system_config (
    id             BIGSERIAL PRIMARY KEY,
    tenant_id      BIGINT NOT NULL,
    config_key     TEXT NOT NULL,
    config_value   TEXT NOT NULL DEFAULT '',
    value_type     TEXT NOT NULL DEFAULT 'string',
    group_key      TEXT NOT NULL DEFAULT 'general',
    description    TEXT NULL,
    default_value  TEXT NULL,
    candidates     JSONB NOT NULL DEFAULT '[]'::jsonb,
    status         SMALLINT NOT NULL DEFAULT 1,
    is_encrypted   BOOLEAN NOT NULL DEFAULT FALSE,
    is_system      BOOLEAN NOT NULL DEFAULT FALSE,
    cache_ttl_ms   INTEGER NULL,
    version        INTEGER NOT NULL DEFAULT 1,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_system_config_key UNIQUE (tenant_id, config_key),
    CONSTRAINT ck_system_config_key CHECK (config_key ~ '^[a-z][a-z0-9_]{0,127}$'),
    CONSTRAINT ck_system_config_group CHECK (group_key ~ '^[a-z][a-z0-9_]{0,63}$'),
    CONSTRAINT ck_system_config_type CHECK (value_type IN ('string', 'number', 'select', 'multi_select', 'text', 'secret')),
    CONSTRAINT ck_system_config_status CHECK (status IN (0, 1)),
    CONSTRAINT ck_system_config_candidates CHECK (jsonb_typeof(candidates) = 'array'),
    CONSTRAINT ck_system_config_version CHECK (version >= 1),
    CONSTRAINT ck_system_config_ttl CHECK (cache_ttl_ms IS NULL OR cache_ttl_ms >= 0)
);
CREATE INDEX IF NOT EXISTS idx_system_config_group ON cbos.system_config (tenant_id, group_key, status);

CREATE TABLE IF NOT EXISTS cbos.system_config_history (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    config_key   TEXT NOT NULL,
    action       TEXT NOT NULL,
    old_value    TEXT NULL,
    new_value    TEXT NULL,
    old_version  INTEGER NULL,
    new_version  INTEGER NULL,
    operator     TEXT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_system_config_history_action CHECK (action IN ('create', 'update', 'toggle', 'delete', 'rollback'))
);
CREATE INDEX IF NOT EXISTS idx_system_config_history_key ON cbos.system_config_history (tenant_id, config_key, created_at DESC);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['system_config', 'system_config_history'] LOOP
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
