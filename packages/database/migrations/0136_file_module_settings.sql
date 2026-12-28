-- ============================================================================
-- 0136_file_module_settings：Uploads 模块选项运行时目录
-- 同步 schema：0024_files_domain.sql、0025_files_rpc.sql
-- 安全：file.module 仅保留格式约束，取值由 file_module 启用目录在 RPC 层强校验；
--       有文件引用的模块禁止停用或删除，避免产生孤儿归属。
-- 目录：基座仅内置 doc/attachment，业务模块分类由业务模块经 fileModules 声明与模块 SQL 播种。
-- 幂等：约束先 DROP 后建；表、索引、策略与 RPC 均可重复执行；内置模块种子冲突跳过。
-- ============================================================================

ALTER TABLE cbos.file DROP CONSTRAINT IF EXISTS ck_file_module;
ALTER TABLE cbos.file ADD CONSTRAINT ck_file_module CHECK (module ~ '^[a-z][a-z0-9_]{0,31}$');

CREATE TABLE IF NOT EXISTS cbos.file_module (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    module_key   TEXT NOT NULL,
    label        TEXT NOT NULL,
    sort_order   INTEGER NOT NULL DEFAULT 0,
    status       SMALLINT NOT NULL DEFAULT 1,
    max_bytes    BIGINT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_file_module_key UNIQUE (tenant_id, module_key),
    CONSTRAINT ck_file_module_key CHECK (module_key ~ '^[a-z][a-z0-9_]{0,31}$'),
    CONSTRAINT ck_file_module_label CHECK (label <> '' AND char_length(label) <= 64),
    CONSTRAINT ck_file_module_status CHECK (status IN (0, 1)),
    CONSTRAINT ck_file_module_max_bytes CHECK (max_bytes IS NULL OR max_bytes > 0)
);
CREATE INDEX IF NOT EXISTS idx_file_module_tenant ON cbos.file_module (tenant_id, status, sort_order, id);

ALTER TABLE cbos.file_module ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.file_module FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos.file_module;
CREATE POLICY tenant_isolation ON cbos.file_module
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

INSERT INTO cbos.file_module (tenant_id, module_key, label, sort_order, status)
VALUES
    (1, 'doc', '文档', 3, 1),
    (1, 'attachment', '附件', 4, 1)
ON CONFLICT (tenant_id, module_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.file_record(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_name text := LEFT(btrim(COALESCE(v_payload->>'fileName', '')), 255);
    v_storage_name text := LEFT(btrim(COALESCE(v_payload->>'storageName', '')), 255);
    v_mime text := LEFT(btrim(COALESCE(v_payload->>'mimeType', '')), 128);
    v_size bigint := NULLIF(v_payload->>'sizeBytes', '')::bigint;
    v_url text := btrim(COALESCE(v_payload->>'fileUrl', ''));
    v_path text := btrim(COALESCE(v_payload->>'storagePath', ''));
    v_md5 text := LEFT(NULLIF(btrim(COALESCE(v_payload->>'md5', '')), ''), 64);
    v_uploader text := LEFT(NULLIF(btrim(COALESCE(v_payload->>'uploaderId', '')), ''), 128);
    v_module text := COALESCE(NULLIF(btrim(COALESCE(v_payload->>'module', '')), ''), 'attachment');
    v_row cbos.file%ROWTYPE;
BEGIN
    IF v_name = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '文件名不能为空');
    END IF;
    IF v_mime = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_MIME', 'message', '文件类型不能为空');
    END IF;
    IF v_size IS NULL OR v_size < 0 OR v_size > 104857600 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_SIZE', 'message', '文件大小不合法');
    END IF;
    IF v_url NOT LIKE 'http://%' AND v_url NOT LIKE 'https://%' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_URL', 'message', '文件地址必须为 http/https');
    END IF;
    IF char_length(v_url) > 1024 OR v_path !~ '^[A-Za-z0-9_./-]{1,255}$' OR position('..' IN v_path) > 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PATH', 'message', '存储路径不合法');
    END IF;
    IF v_module !~ '^[a-z][a-z0-9_]{0,31}$'
       OR NOT EXISTS (SELECT 1 FROM cbos.file_module AS m WHERE m.tenant_id = p_tenant_id AND m.module_key = v_module AND m.status = 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_MODULE', 'message', '文件归属模块未启用');
    END IF;
    IF EXISTS (SELECT 1 FROM cbos.file_module AS m WHERE m.tenant_id = p_tenant_id AND m.module_key = v_module AND m.max_bytes IS NOT NULL AND v_size > m.max_bytes) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_SIZE', 'message', '文件大小超出模块上限');
    END IF;
    IF v_storage_name = '' THEN
        v_storage_name := 'file';
    END IF;
    INSERT INTO cbos.file
        (tenant_id, file_name, storage_name, mime_type, size_bytes, file_url, storage_path, md5, uploader_id, module)
    VALUES
        (p_tenant_id, v_name, v_storage_name, v_mime, v_size, v_url, v_path, v_md5, v_uploader, v_module)
    ON CONFLICT (tenant_id, storage_path) DO UPDATE SET
        file_name = EXCLUDED.file_name,
        storage_name = EXCLUDED.storage_name,
        mime_type = EXCLUDED.mime_type,
        size_bytes = EXCLUDED.size_bytes,
        file_url = EXCLUDED.file_url,
        md5 = EXCLUDED.md5,
        uploader_id = COALESCE(EXCLUDED.uploader_id, cbos.file.uploader_id),
        module = EXCLUDED.module
    RETURNING * INTO v_row;
    RETURN jsonb_build_object('ok', true, 'data', public._file_item_json(v_row));
END;
$$;

CREATE OR REPLACE FUNCTION public.file_module_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'key', m.module_key, 'label', m.label, 'order', m.sort_order, 'maxBytes', m.max_bytes
    ) ORDER BY m.sort_order, m.id), '[]'::jsonb)
    FROM cbos.file_module AS m
    WHERE m.tenant_id = p_tenant_id AND m.status = 1;
$$;

CREATE OR REPLACE FUNCTION public.file_module_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_key text := LEFT(btrim(COALESCE(v_payload->>'key', '')), 32);
    v_label text := LEFT(btrim(COALESCE(v_payload->>'label', '')), 64);
    v_order integer := COALESCE(NULLIF(v_payload->>'order', '')::integer, 0);
    v_status smallint := COALESCE(NULLIF(v_payload->>'status', '')::smallint, 1);
    v_max_bytes bigint := NULLIF(v_payload->>'maxBytes', '')::bigint;
    v_row cbos.file_module%ROWTYPE;
BEGIN
    IF v_key !~ '^[a-z][a-z0-9_]{0,31}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模块键不合法');
    END IF;
    IF v_label = '' OR v_status NOT IN (0, 1) OR (v_max_bytes IS NOT NULL AND v_max_bytes <= 0) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模块参数不合法');
    END IF;
    IF v_status = 0 AND EXISTS (SELECT 1 FROM cbos.file AS f WHERE f.tenant_id = p_tenant_id AND f.module = v_key) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FILE_REFERENCED', 'message', '模块已存在文件引用，不可停用');
    END IF;
    INSERT INTO cbos.file_module (tenant_id, module_key, label, sort_order, status, max_bytes)
    VALUES (p_tenant_id, v_key, v_label, v_order, v_status, v_max_bytes)
    ON CONFLICT (tenant_id, module_key) DO UPDATE SET
        label = EXCLUDED.label, sort_order = EXCLUDED.sort_order,
        status = EXCLUDED.status, max_bytes = EXCLUDED.max_bytes, updated_at = NOW()
    RETURNING * INTO v_row;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'key', v_row.module_key, 'label', v_row.label, 'order', v_row.sort_order,
        'status', v_row.status, 'maxBytes', v_row.max_bytes
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.file_module_delete(p_tenant_id bigint, p_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM cbos.file AS f WHERE f.tenant_id = p_tenant_id AND f.module = p_key) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FILE_REFERENCED', 'message', '模块已存在文件引用，不可删除');
    END IF;
    DELETE FROM cbos.file_module WHERE tenant_id = p_tenant_id AND module_key = p_key;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('key', p_key));
END;
$$;

REVOKE ALL ON FUNCTION public.file_module_list (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_module_upsert (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_module_delete (bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.file_module_list (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_module_upsert (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_module_delete (bigint, text) TO service_role;
