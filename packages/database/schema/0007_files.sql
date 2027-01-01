-- ============================================================================
-- 0007_files：文件与文件模块目录最终态
-- 归纳来源：0024_files_domain、0025_files_rpc
-- 约束：按文件名升序执行；租户归属表启用 FORCE RLS，RPC 为 SECURITY DEFINER 且仅授 service_role；
--       业务查询一律参数化，禁止 SQL 拼接，tenant_id 由云函数按登录会话推导。
-- ============================================================================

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

-- ============================================================================
-- 0025_files_rpc：文件登记、查询、删除引用校验、用量统计、模块目录与引用同步 RPC
-- 复用约定：云函数经 RdbService.rpc 调用；p_tenant_id 由服务端身份推导，禁止客户端传入。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；
--       删除前检查 file_relation，有引用拒绝；模块取值由 file_module 启用目录强校验。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行；file 按 (tenant_id, storage_path) 冲突更新，引用同步先删后插。
-- ============================================================================

CREATE OR REPLACE FUNCTION public._file_item_json(p_file cbos.file)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', p_file.id, 'fileName', p_file.file_name, 'storageName', p_file.storage_name,
        'mimeType', p_file.mime_type, 'sizeBytes', p_file.size_bytes, 'fileUrl', p_file.file_url,
        'storagePath', p_file.storage_path, 'md5', p_file.md5, 'uploaderId', p_file.uploader_id,
        'module', p_file.module,
        'createdAt', to_char(p_file.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'relationCount', (
            SELECT count(*)::integer FROM cbos.file_relation AS r
            WHERE r.tenant_id = p_file.tenant_id AND r.file_id = p_file.id
        )
    )
$$;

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
    v_policy jsonb := '{}'::jsonb;
    v_ext text;
    v_row cbos.file%ROWTYPE;
BEGIN
    v_ext := lower(COALESCE((regexp_match(v_path, '\.([A-Za-z0-9]+)$'))[1], ''));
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
    SELECT COALESCE(m.policy, '{}'::jsonb) INTO v_policy
    FROM cbos.file_module AS m
    WHERE m.tenant_id = p_tenant_id AND m.module_key = v_module AND m.status = 1
    LIMIT 1;
    IF jsonb_typeof(v_policy->'allowedMimes') = 'array'
       AND jsonb_array_length(v_policy->'allowedMimes') > 0
       AND NOT ((v_policy->'allowedMimes') ? v_mime) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_MIME', 'message', '文件类型不在模块允许范围');
    END IF;
    IF jsonb_typeof(v_policy->'allowedExtensions') = 'array'
       AND jsonb_array_length(v_policy->'allowedExtensions') > 0
       AND NOT ((v_policy->'allowedExtensions') ? v_ext) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_MIME', 'message', '文件类型不在模块允许范围');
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

CREATE OR REPLACE FUNCTION public.file_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_page integer := GREATEST(COALESCE(NULLIF(p_query->>'page', '')::integer, 1), 1);
    v_page_size integer := LEAST(GREATEST(COALESCE(NULLIF(p_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset integer := (v_page - 1) * v_page_size;
    v_modules text[] := '{}'::text[];
    v_keyword text := btrim(COALESCE(p_query->>'keyword', ''));
    v_result jsonb;
BEGIN
    IF jsonb_typeof(p_query->'modules') = 'array' THEN
        v_modules := ARRAY(SELECT jsonb_array_elements_text(p_query->'modules'));
    END IF;
    WITH filtered AS (
        SELECT f.* FROM cbos.file AS f
        WHERE f.tenant_id = p_tenant_id
          AND (cardinality(v_modules) = 0 OR f.module = ANY(v_modules))
          AND (v_keyword = ''
               OR position(lower(v_keyword) IN lower(f.file_name)) > 0
               OR position(lower(v_keyword) IN lower(f.storage_name)) > 0)
    ), paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((SELECT jsonb_agg(public._file_item_json(f) ORDER BY f.created_at DESC, f.id DESC)
            FROM paged AS f), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.file_get(p_tenant_id bigint, p_file_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_file cbos.file%ROWTYPE;
BEGIN
    SELECT * INTO v_file FROM cbos.file AS f
    WHERE f.tenant_id = p_tenant_id AND f.id = p_file_id LIMIT 1;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    RETURN public._file_item_json(v_file) || jsonb_build_object('relations', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', r.id, 'fileId', r.file_id, 'refType', r.ref_type, 'refId', r.ref_id,
            'refField', r.ref_field,
            'createdAt', to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY r.id)
        FROM cbos.file_relation AS r
        WHERE r.tenant_id = p_tenant_id AND r.file_id = p_file_id
    ), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.file_delete(p_tenant_id bigint, p_file_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id bigint;
    v_refs integer := 0;
BEGIN
    IF p_file_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '文件 ID 不合法');
    END IF;
    SELECT f.id INTO v_id FROM cbos.file AS f
    WHERE f.tenant_id = p_tenant_id AND f.id = p_file_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '文件不存在');
    END IF;
    SELECT count(*)::integer INTO v_refs FROM cbos.file_relation AS r
    WHERE r.tenant_id = p_tenant_id AND r.file_id = v_id;
    IF v_refs > 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FILE_REFERENCED', 'message', '文件存在业务引用，不可删除');
    END IF;
    DELETE FROM cbos.file AS f WHERE f.tenant_id = p_tenant_id AND f.id = v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.file_usage(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'totalFiles', COALESCE((SELECT count(*)::integer FROM cbos.file WHERE tenant_id = p_tenant_id), 0),
        'totalSizeBytes', COALESCE((SELECT sum(size_bytes)::bigint FROM cbos.file WHERE tenant_id = p_tenant_id), 0),
        'byModule', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'module', x.module, 'fileCount', x.file_count, 'sizeBytes', x.size_bytes
            ) ORDER BY x.module)
            FROM (
                SELECT f.module, count(*)::integer AS file_count, COALESCE(sum(f.size_bytes), 0)::bigint AS size_bytes
                FROM cbos.file AS f WHERE f.tenant_id = p_tenant_id GROUP BY f.module
            ) AS x
        ), '[]'::jsonb)
    )
$$;

CREATE OR REPLACE FUNCTION public.file_relation_sync(
    p_tenant_id bigint,
    p_ref_type text,
    p_ref_id bigint,
    p_ref_field text,
    p_file_urls text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_ref_type text := btrim(COALESCE(p_ref_type, ''));
    v_ref_field text := LEFT(btrim(COALESCE(p_ref_field, '')), 64);
    v_linked integer := 0;
BEGIN
    IF v_ref_type !~ '^[a-z0-9_]{1,32}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '引用类型不合法');
    END IF;
    IF p_ref_id IS NULL OR p_ref_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '引用对象 ID 不合法');
    END IF;
    IF p_file_urls IS NOT NULL AND COALESCE(array_length(p_file_urls, 1), 0) > 200 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '单次同步引用数量超出上限');
    END IF;
    DELETE FROM cbos.file_relation AS r
    WHERE r.tenant_id = p_tenant_id AND r.ref_type = v_ref_type
      AND r.ref_id = p_ref_id AND r.ref_field = v_ref_field;
    IF p_file_urls IS NOT NULL AND COALESCE(array_length(p_file_urls, 1), 0) > 0 THEN
        INSERT INTO cbos.file_relation (tenant_id, file_id, ref_type, ref_id, ref_field)
        SELECT p_tenant_id, f.id, v_ref_type, p_ref_id, v_ref_field
        FROM (SELECT DISTINCT unnest(p_file_urls) AS url) AS u
        JOIN cbos.file AS f ON f.tenant_id = p_tenant_id AND f.file_url = u.url
        ON CONFLICT (tenant_id, file_id, ref_type, ref_id, ref_field) DO NOTHING;
        GET DIAGNOSTICS v_linked = ROW_COUNT;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'refType', v_ref_type, 'refId', p_ref_id, 'refField', v_ref_field, 'linked', v_linked
    ));
END;
$$;

-- 模块目录：读取当前租户已启用的文件归属模块（含策略）
CREATE OR REPLACE FUNCTION public.file_module_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'key', m.module_key, 'label', m.label, 'order', m.sort_order, 'maxBytes', m.max_bytes,
        'policy', COALESCE(m.policy, '{}'::jsonb)
    ) ORDER BY m.sort_order, m.id), '[]'::jsonb)
    FROM cbos.file_module AS m
    WHERE m.tenant_id = p_tenant_id AND m.status = 1;
$$;

-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
REVOKE ALL ON FUNCTION public._file_item_json(cbos.file) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_record (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_list (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_get (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_delete (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_usage (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_module_list (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_relation_sync (bigint, text, bigint, text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._file_item_json(cbos.file) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_record (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_list (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_get (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_delete (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_usage (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_module_list (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_relation_sync (bigint, text, bigint, text, text[]) TO service_role;
