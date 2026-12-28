-- ============================================================================
-- 0141_file_module_policy：文件模块目录策略、版本 CAS 与声明同步
-- 同步 schema：0024_files_domain.sql、0025_files_rpc.sql
-- 安全：策略仅允许在全局白名单内收紧；管理端 upsert 支持版本 CAS；
--       sync 仅插入缺失项（source=module），不覆盖已有运行时配置；
--       file_record 在 RPC 层复验模块策略的 MIME 与扩展名白名单。
-- 幂等：ALTER TABLE ... IF NOT EXISTS；约束先 DROP 后建；函数 CREATE OR REPLACE。
-- ============================================================================

ALTER TABLE cbos.file_module ADD COLUMN IF NOT EXISTS policy JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE cbos.file_module ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'admin';
ALTER TABLE cbos.file_module ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE cbos.file_module DROP CONSTRAINT IF EXISTS ck_file_module_policy;
ALTER TABLE cbos.file_module ADD CONSTRAINT ck_file_module_policy CHECK (jsonb_typeof(policy) = 'object');
ALTER TABLE cbos.file_module DROP CONSTRAINT IF EXISTS ck_file_module_source;
ALTER TABLE cbos.file_module ADD CONSTRAINT ck_file_module_source CHECK (source IN ('base', 'module', 'admin'));
ALTER TABLE cbos.file_module DROP CONSTRAINT IF EXISTS ck_file_module_version;
ALTER TABLE cbos.file_module ADD CONSTRAINT ck_file_module_version CHECK (version >= 1);

UPDATE cbos.file_module SET source = 'base'
WHERE tenant_id = 1 AND module_key IN ('doc', 'attachment') AND source = 'admin';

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
    v_module text := NULLIF(btrim(COALESCE(p_query->>'module', '')), '');
    v_keyword text := btrim(COALESCE(p_query->>'keyword', ''));
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT f.* FROM cbos.file AS f
        WHERE f.tenant_id = p_tenant_id
          AND (v_module IS NULL OR f.module = v_module)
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

-- 模块目录：管理端读取全量目录（含停用项、来源与版本）
CREATE OR REPLACE FUNCTION public.file_module_admin_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'key', m.module_key, 'label', m.label, 'order', m.sort_order, 'status', m.status,
        'maxBytes', m.max_bytes, 'policy', COALESCE(m.policy, '{}'::jsonb),
        'source', m.source, 'version', m.version
    ) ORDER BY m.sort_order, m.id), '[]'::jsonb)
    FROM cbos.file_module AS m
    WHERE m.tenant_id = p_tenant_id;
$$;

-- 模块目录：新增或更新模块选项；支持策略、来源与版本 CAS，已存在文件引用时禁止停用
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
    v_policy jsonb := COALESCE(v_payload->'policy', '{}'::jsonb);
    v_expected_version bigint := NULLIF(v_payload->>'version', '')::bigint;
    v_existing cbos.file_module%ROWTYPE;
    v_row cbos.file_module%ROWTYPE;
BEGIN
    IF v_key !~ '^[a-z][a-z0-9_]{0,31}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模块键不合法');
    END IF;
    IF v_label = '' OR v_status NOT IN (0, 1) OR (v_max_bytes IS NOT NULL AND (v_max_bytes <= 0 OR v_max_bytes > 104857600)) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模块参数不合法');
    END IF;
    IF jsonb_typeof(v_policy) <> 'object'
       OR (v_policy ? 'allowedMimes' AND jsonb_typeof(v_policy->'allowedMimes') <> 'array')
       OR (v_policy ? 'allowedExtensions' AND jsonb_typeof(v_policy->'allowedExtensions') <> 'array') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模块策略格式不合法');
    END IF;
    SELECT * INTO v_existing FROM cbos.file_module AS m
    WHERE m.tenant_id = p_tenant_id AND m.module_key = v_key FOR UPDATE;
    IF FOUND AND v_expected_version IS NOT NULL AND v_existing.version <> v_expected_version THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '模块目录已被修改，请刷新后重试');
    END IF;
    IF v_status = 0 AND EXISTS (SELECT 1 FROM cbos.file AS f WHERE f.tenant_id = p_tenant_id AND f.module = v_key) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FILE_REFERENCED', 'message', '模块已存在文件引用，不可停用');
    END IF;
    INSERT INTO cbos.file_module (tenant_id, module_key, label, sort_order, status, max_bytes, policy, source, version)
    VALUES (p_tenant_id, v_key, v_label, v_order, v_status, v_max_bytes, v_policy, 'admin', 1)
    ON CONFLICT (tenant_id, module_key) DO UPDATE SET
        label = EXCLUDED.label, sort_order = EXCLUDED.sort_order,
        status = EXCLUDED.status, max_bytes = EXCLUDED.max_bytes,
        policy = EXCLUDED.policy, source = 'admin',
        version = cbos.file_module.version + 1, updated_at = NOW()
    RETURNING * INTO v_row;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'key', v_row.module_key, 'label', v_row.label, 'order', v_row.sort_order,
        'status', v_row.status, 'maxBytes', v_row.max_bytes,
        'policy', v_row.policy, 'source', v_row.source, 'version', v_row.version
    ));
END;
$$;

-- 模块目录：按业务模块声明幂等播种，仅插入缺失项，不覆盖已有运行时配置
CREATE OR REPLACE FUNCTION public.file_module_sync(p_tenant_id bigint, p_modules jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_items jsonb := CASE WHEN jsonb_typeof(p_modules) = 'array' THEN p_modules ELSE '[]'::jsonb END;
    v_item jsonb;
    v_key text;
    v_label text;
    v_order integer;
    v_max_bytes bigint;
    v_policy jsonb;
    v_inserted integer := 0;
    v_skipped integer := 0;
BEGIN
    IF p_modules IS NULL OR jsonb_typeof(p_modules) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模块同步参数不合法');
    END IF;
    FOR v_item IN SELECT value FROM jsonb_array_elements(v_items) LOOP
        v_key := LEFT(btrim(COALESCE(v_item->>'key', '')), 32);
        v_label := LEFT(btrim(COALESCE(v_item->>'label', '')), 64);
        v_order := COALESCE(NULLIF(v_item->>'order', '')::integer, 0);
        v_max_bytes := NULLIF(v_item->>'maxBytes', '')::bigint;
        v_policy := COALESCE(v_item->'policy', '{}'::jsonb);
        IF v_key !~ '^[a-z][a-z0-9_]{0,31}$' OR v_label = ''
           OR (v_max_bytes IS NOT NULL AND (v_max_bytes <= 0 OR v_max_bytes > 104857600))
           OR jsonb_typeof(v_policy) <> 'object'
           OR (v_policy ? 'allowedMimes' AND jsonb_typeof(v_policy->'allowedMimes') <> 'array')
           OR (v_policy ? 'allowedExtensions' AND jsonb_typeof(v_policy->'allowedExtensions') <> 'array') THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模块同步参数不合法');
        END IF;
        INSERT INTO cbos.file_module (tenant_id, module_key, label, sort_order, status, max_bytes, policy, source, version)
        VALUES (p_tenant_id, v_key, v_label, v_order, 1, v_max_bytes, v_policy, 'module', 1)
        ON CONFLICT (tenant_id, module_key) DO NOTHING;
        IF FOUND THEN
            v_inserted := v_inserted + 1;
        ELSE
            v_skipped := v_skipped + 1;
        END IF;
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('inserted', v_inserted, 'skipped', v_skipped));
END;
$$;

-- 模块目录：删除无引用的模块选项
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

-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
REVOKE ALL ON FUNCTION public._file_item_json(cbos.file) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_record (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_list (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_get (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_delete (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_usage (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_module_list (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_module_admin_list (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_module_upsert (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_module_delete (bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_module_sync (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.file_relation_sync (bigint, text, bigint, text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._file_item_json(cbos.file) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_record (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_list (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_get (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_delete (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_usage (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_module_list (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_module_admin_list (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_module_upsert (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_module_delete (bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_module_sync (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_relation_sync (bigint, text, bigint, text, text[]) TO service_role;
