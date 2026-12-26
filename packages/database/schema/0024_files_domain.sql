-- ============================================================================
-- 0024_files_domain：文件服务域表（file / file_relation）
-- 约定：文件按 (tenant_id, storage_path) 唯一；file_relation 按 (tenant_id, file_id, ref_type, ref_id, ref_field) 唯一。
-- 安全：两表启用 ENABLE + FORCE RLS，策略按 current_setting('app.current_tenant', true)::bigint；
--       文件记录只存元数据与 URL，不存对象内容与访问密钥。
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
    CONSTRAINT ck_file_module CHECK (module IN ('avatar', 'product', 'doc', 'attachment')),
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

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['file', 'file_relation'] LOOP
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
