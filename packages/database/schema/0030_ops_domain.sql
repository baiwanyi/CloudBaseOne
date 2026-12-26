-- ============================================================================
-- 0030_ops_domain：系统运维域表（data_snapshot / operation_log / log_export_audit）
-- 约定：快照仅存元数据与对象键（内容加密存云存储）；操作日志 append-only，写入前对敏感字段掩码；
--       导出审计记录筛选条件与导出行数。三表均带 tenant_id 并启用 ENABLE + FORCE RLS。
-- 安全：策略按 current_setting('app.current_tenant', true)::bigint 隔离；详情读取再次掩码。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，策略先 DROP 后建。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.data_snapshot (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL,
    type            TEXT NOT NULL DEFAULT 'MANUAL',
    name            TEXT NOT NULL DEFAULT '',
    description     TEXT NULL,
    storage_key     TEXT NULL,
    file_size_bytes BIGINT NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'CREATING',
    expired_at      TIMESTAMPTZ NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by      TEXT NULL,
    CONSTRAINT ck_data_snapshot_type CHECK (type IN ('MANUAL', 'DAILY')),
    CONSTRAINT ck_data_snapshot_status CHECK (status IN ('CREATING', 'READY', 'FAILED', 'DELETED')),
    CONSTRAINT ck_data_snapshot_size CHECK (file_size_bytes >= 0)
);
CREATE INDEX IF NOT EXISTS idx_data_snapshot_status ON cbos.data_snapshot (tenant_id, status, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS cbos.operation_log (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    type        TEXT NOT NULL DEFAULT 'operation',
    user_id     TEXT NULL,
    user_name   TEXT NULL,
    module      TEXT NOT NULL DEFAULT '',
    action      TEXT NOT NULL DEFAULT '',
    target_id   TEXT NULL,
    api_method  TEXT NULL,
    api_path    TEXT NULL,
    page_url    TEXT NULL,
    ip          TEXT NULL,
    before_json JSONB NULL,
    after_json  JSONB NULL,
    message     TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_operation_log_type CHECK (type IN ('operation', 'error', 'security'))
);
CREATE INDEX IF NOT EXISTS idx_operation_log_type ON cbos.operation_log (tenant_id, type, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_operation_log_user ON cbos.operation_log (tenant_id, user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_operation_log_ip ON cbos.operation_log (tenant_id, ip, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.log_export_audit (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    operator_id TEXT NOT NULL,
    filter_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    row_count   INTEGER NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_log_export_audit_rows CHECK (row_count >= 0 AND row_count <= 10000)
);
CREATE INDEX IF NOT EXISTS idx_log_export_audit_tenant ON cbos.log_export_audit (tenant_id, created_at DESC, id DESC);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['data_snapshot', 'operation_log', 'log_export_audit'] LOOP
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
