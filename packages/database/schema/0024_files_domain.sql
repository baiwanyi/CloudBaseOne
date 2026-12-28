-- ============================================================================
-- 0024_files_domain：文件服务域表（file / file_relation / file_module）
-- 约定：文件按 (tenant_id, storage_path) 唯一；file_relation 按 (tenant_id, file_id, ref_type, ref_id, ref_field) 唯一；
--       file_module 按 (tenant_id, module_key) 唯一，作为文件归属模块的运行时目录。
-- 安全：三表启用 ENABLE + FORCE RLS，策略按 current_setting('app.current_tenant', true)::bigint；
--       file.module 仅做格式约束，取值由 file_module 启用目录与 file_record RPC 强校验。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，策略先 DROP 后建。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.file (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    file_name    TEXT NOT NULL,
    storage_name TEXT NOT NULL,
    mime_type    TEXT NOT NULL,
    size_bytes   BIGINT NOT NULL DEFAULT 0,
    file_url     TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    md5          TEXT NULL,
    uploader_id  TEXT NULL,
    module       TEXT NOT NULL DEFAULT 'attachment',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_file_storage_path UNIQUE (tenant_id, storage_path),
    CONSTRAINT ck_file_size CHECK (size_bytes >= 0),
    CONSTRAINT ck_file_module CHECK (module ~ '^[a-z][a-z0-9_]{0,31}$'),
    CONSTRAINT ck_file_name CHECK (file_name <> '' AND char_length(file_name) <= 255),
    CONSTRAINT ck_file_mime CHECK (mime_type <> '' AND char_length(mime_type) <= 128),
    CONSTRAINT ck_file_url CHECK (file_url ~ '^https?://' AND char_length(file_url) <= 1024)
);
CREATE INDEX IF NOT EXISTS idx_file_tenant_module ON cbos.file (tenant_id, module, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_file_tenant_md5 ON cbos.file (tenant_id, md5);

CREATE TABLE IF NOT EXISTS cbos.file_relation (
    id        BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    file_id   BIGINT NOT NULL REFERENCES cbos.file (id) ON DELETE CASCADE,
    ref_type  TEXT NOT NULL,
    ref_id    BIGINT NOT NULL,
    ref_field TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_file_relation UNIQUE (tenant_id, file_id, ref_type, ref_id, ref_field)
);
CREATE INDEX IF NOT EXISTS idx_file_relation_ref ON cbos.file_relation (tenant_id, ref_type, ref_id);
CREATE INDEX IF NOT EXISTS idx_file_relation_file ON cbos.file_relation (tenant_id, file_id);

CREATE TABLE IF NOT EXISTS cbos.file_module (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    module_key   TEXT NOT NULL,
    label        TEXT NOT NULL,
    sort_order   INTEGER NOT NULL DEFAULT 0,
    status       SMALLINT NOT NULL DEFAULT 1,
    max_bytes    BIGINT NULL,
    policy       JSONB NOT NULL DEFAULT '{}'::jsonb,
    source       TEXT NOT NULL DEFAULT 'admin',
    version      INTEGER NOT NULL DEFAULT 1,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_file_module_key UNIQUE (tenant_id, module_key),
    CONSTRAINT ck_file_module_key CHECK (module_key ~ '^[a-z][a-z0-9_]{0,31}$'),
    CONSTRAINT ck_file_module_label CHECK (label <> '' AND char_length(label) <= 64),
    CONSTRAINT ck_file_module_status CHECK (status IN (0, 1)),
    CONSTRAINT ck_file_module_max_bytes CHECK (max_bytes IS NULL OR max_bytes > 0),
    CONSTRAINT ck_file_module_policy CHECK (jsonb_typeof(policy) = 'object'),
    CONSTRAINT ck_file_module_source CHECK (source IN ('base', 'module', 'admin')),
    CONSTRAINT ck_file_module_version CHECK (version >= 1)
);
CREATE INDEX IF NOT EXISTS idx_file_module_tenant ON cbos.file_module (tenant_id, status, sort_order, id);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['file', 'file_relation', 'file_module'] LOOP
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
