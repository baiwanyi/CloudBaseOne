-- ============================================================================
-- 0010_ops_snapshot：数据快照导出、白名单与恢复最终态
-- 归纳来源：0034_ops_snapshot_export、0035_snapshot_allowed_table、0084_snapshot_restore
-- 约束：按文件名升序执行；租户归属表启用 FORCE RLS，RPC 为 SECURITY DEFINER 且仅授 service_role；
--       业务查询一律参数化，禁止 SQL 拼接，tenant_id 由云函数按登录会话推导。
-- ============================================================================

-- ============================================================================
-- 0034_ops_snapshot_export：租户数据快照导出 RPC（白名单配置表 + 敏感字段掩码）
-- 复用约定：system 云函数创建快照时经 RdbService.rpc 调用，结果加密上传至 cms 云存储；
--           可导出表清单由 cbos.snapshot_allowed_table 提供，业务模块按需登记自己的表。
-- 安全：SECURITY DEFINER + 固定 search_path；仅导出白名单表且每表强制按 tenant_id 过滤；
--       复用 _ops_mask_jsonb 掩码敏感键；不含租户用户、凭证配置、运维日志与旧集合表。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行；撤销 PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ops_snapshot_export(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_tables text[];
    v_table text;
    v_rows jsonb;
    v_data jsonb := '{}'::jsonb;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    SELECT COALESCE(array_agg(table_name ORDER BY table_name), ARRAY[]::text[]) INTO v_tables
    FROM cbos.snapshot_allowed_table;
    FOREACH v_table IN ARRAY v_tables LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM pg_catalog.pg_attribute AS a
            JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid
            JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
            WHERE n.nspname = 'cbos'
              AND c.relname = v_table
              AND a.attname = 'tenant_id'
              AND a.attnum > 0
              AND NOT a.attisdropped
        ) THEN
            CONTINUE;
        END IF;
        EXECUTE format(
            'SELECT COALESCE(jsonb_agg(public._ops_mask_jsonb(to_jsonb(t))), ''[]''::jsonb) FROM cbos.%I AS t WHERE t.tenant_id = $1',
            v_table
        ) INTO v_rows USING p_tenant_id;
        v_data := v_data || jsonb_build_object(v_table, v_rows);
    END LOOP;
    RETURN jsonb_build_object(
        'ok', true,
        'data', jsonb_build_object(
            'tenantId', p_tenant_id,
            'generatedAt', public._ops_iso_ts(NOW()),
            'tables', v_data
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.ops_snapshot_export(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ops_snapshot_export(bigint) TO service_role;

-- ============================================================================
-- 0035_snapshot_allowed_table：快照导出/恢复可操作表白名单配置
-- 复用约定：基座与业务模块在模块 SQL 中登记表名；ops_snapshot_export / ops_snapshot_restore
--           从本表读取白名单，不再在函数体内硬编码业务表。
-- 安全：表名受格式约束；仅函数 SECURITY DEFINER 访问，不向匿名或客户端开放；不含租户数据列。
-- 幂等：CREATE TABLE IF NOT EXISTS / INSERT ... ON CONFLICT DO NOTHING。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.snapshot_allowed_table (
    table_name TEXT PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_snapshot_allowed_table_name CHECK (table_name ~ '^[a-z][a-z0-9_]{0,62}$')
);

REVOKE ALL ON TABLE cbos.snapshot_allowed_table FROM PUBLIC;

INSERT INTO cbos.snapshot_allowed_table (table_name)
VALUES
    ('system_config'),
    ('system_config_history'),
    ('file'),
    ('file_relation'),
    ('posts'),
    ('postmeta'),
    ('terms'),
    ('term_taxonomy'),
    ('term_relationships'),
    ('termmeta'),
    ('static_sites'),
    ('static_site_templates'),
    ('static_site_contents'),
    ('static_site_builds'),
    ('static_site_build_pages')
ON CONFLICT (table_name) DO NOTHING;

-- ============================================================================
-- 0084_snapshot_restore：快照恢复（P1）审计表与白名单导入 RPC
-- 复用约定：system 云函数下载并解密 READY 快照后经 RdbService.rpc 调用，敏感字段由服务端剔除；
--           可恢复表白名单由 cbos.snapshot_allowed_table 提供，业务模块按需登记自己的表。
-- 安全：SECURITY DEFINER + 固定 search_path；仅允许配置白名单表；强制 tenant_id 并按 id 冲突更新；
--       值为 "***" 的掩码字段不写回，避免覆盖真实敏感数据；审计与恢复同事务。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行；撤销 PUBLIC 仅授 service_role。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.snapshot_restore (
    id                BIGSERIAL PRIMARY KEY,
    tenant_id         BIGINT NOT NULL,
    snapshot_id       BIGINT NOT NULL,
    status            TEXT NOT NULL,
    allowed_tables    JSONB NOT NULL DEFAULT '[]'::jsonb,
    restored_rows     BIGINT NOT NULL DEFAULT 0,
    skipped_masked    BIGINT NOT NULL DEFAULT 0,
    operator          TEXT NOT NULL,
    reason            TEXT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_snapshot_restore_status CHECK (status IN ('SUCCESS', 'FAILED'))
);

CREATE INDEX IF NOT EXISTS idx_snapshot_restore_tenant ON cbos.snapshot_restore (tenant_id, snapshot_id, created_at DESC, id DESC);

DO $$
BEGIN
    ALTER TABLE cbos.snapshot_restore ENABLE ROW LEVEL SECURITY;
    ALTER TABLE cbos.snapshot_restore FORCE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS tenant_isolation ON cbos.snapshot_restore;
    CREATE POLICY tenant_isolation ON cbos.snapshot_restore
        USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
        WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);
END $$;

CREATE OR REPLACE FUNCTION public.ops_snapshot_restore(
    p_tenant_id bigint,
    p_snapshot_id bigint,
    p_payload jsonb,
    p_allowed_tables text[],
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_allowed text[] := ARRAY[]::text[];
    v_table text;
    v_row jsonb;
    v_clean jsonb;
    v_keys text[];
    v_cols text;
    v_values text;
    v_set text;
    v_masked bigint;
    v_total bigint := 0;
    v_skipped bigint := 0;
    v_tables jsonb := '{}'::jsonb;
    v_snapshot cbos.data_snapshot%ROWTYPE;
    v_reason text;
BEGIN
    SELECT COALESCE(array_agg(table_name ORDER BY table_name), ARRAY[]::text[]) INTO v_allowed
    FROM cbos.snapshot_allowed_table;
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 OR p_snapshot_id IS NULL OR p_snapshot_id <= 0
       OR p_allowed_tables IS NULL OR array_length(p_allowed_tables, 1) IS NULL
       OR p_operator IS NULL OR btrim(p_operator) = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '恢复参数不合法');
    END IF;
    FOREACH v_table IN ARRAY p_allowed_tables LOOP
        IF NOT (v_table = ANY(v_allowed)) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'TABLE_NOT_ALLOWED', 'message', format('表 %s 不在恢复白名单', v_table));
        END IF;
    END LOOP;
    SELECT * INTO v_snapshot
    FROM cbos.data_snapshot
    WHERE tenant_id = p_tenant_id AND id = p_snapshot_id AND status = 'READY' AND storage_key IS NOT NULL;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SNAPSHOT_NOT_READY', 'message', '快照不存在或不是 READY 状态');
    END IF;
    IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object'
       OR NULLIF(btrim(COALESCE(p_payload->>'tenantId', '')), '')::bigint IS DISTINCT FROM p_tenant_id
       OR jsonb_typeof(p_payload->'tables') <> 'object' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SNAPSHOT_INVALID', 'message', '快照内容与租户不匹配');
    END IF;

    BEGIN
        FOREACH v_table IN ARRAY p_allowed_tables LOOP
            IF NOT (p_payload->'tables' ? v_table) THEN CONTINUE; END IF;
            IF jsonb_typeof(p_payload->'tables'->v_table) <> 'array' THEN
                RAISE EXCEPTION '表 % 的快照数据不是数组', v_table;
            END IF;
            FOR v_row IN SELECT value FROM jsonb_array_elements(p_payload->'tables'->v_table) LOOP
                IF jsonb_typeof(v_row) <> 'object' THEN
                    RAISE EXCEPTION '表 % 存在非对象快照行', v_table;
                END IF;
                SELECT COALESCE(jsonb_object_agg(key, value) FILTER (WHERE value <> '"***"'::jsonb AND key <> 'tenant_id'), '{}'::jsonb),
                       COALESCE(SUM(CASE WHEN value = '"***"'::jsonb THEN 1 ELSE 0 END), 0)::bigint
                INTO v_clean, v_masked
                FROM jsonb_each(v_row);
                v_skipped := v_skipped + v_masked;
                SELECT array_agg(c.column_name ORDER BY c.column_name)
                INTO v_keys
                FROM information_schema.columns AS c
                WHERE c.table_schema = 'cbos' AND c.table_name = v_table
                  AND c.column_name <> 'tenant_id'
                  AND c.column_name = ANY(ARRAY(SELECT jsonb_object_keys(v_clean)));
                IF v_keys IS NULL OR array_length(v_keys, 1) IS NULL THEN CONTINUE; END IF;
                SELECT string_agg(format('%I', k), ', '),
                       string_agg(format('(v_rec).%I', k), ', '),
                       string_agg(format('%I = EXCLUDED.%I', k, k), ', ')
                INTO v_cols, v_values, v_set
                FROM unnest(v_keys) AS k;
                EXECUTE format(
                    'INSERT INTO cbos.%I (tenant_id, %s) SELECT $1, %s FROM jsonb_populate_record(NULL::cbos.%I, $2) AS v_rec '
                    || 'ON CONFLICT (id) DO UPDATE SET %s WHERE cbos.%I.tenant_id = $1',
                    v_table, v_cols, v_values, v_table, v_set, v_table
                ) USING p_tenant_id, v_clean;
                v_total := v_total + 1;
            END LOOP;
            v_tables := v_tables || jsonb_build_object(v_table, jsonb_array_length(p_payload->'tables'->v_table));
        END LOOP;
    EXCEPTION WHEN OTHERS THEN
        v_reason := left(SQLERRM, 200);
        INSERT INTO cbos.snapshot_restore (tenant_id, snapshot_id, status, allowed_tables, restored_rows, skipped_masked, operator, reason)
        VALUES (p_tenant_id, p_snapshot_id, 'FAILED', to_jsonb(p_allowed_tables), v_total, v_skipped, p_operator, v_reason);
        RETURN jsonb_build_object('ok', false, 'code', 'RESTORE_FAILED', 'message', '快照恢复失败，已写入审计记录');
    END;

    INSERT INTO cbos.snapshot_restore (tenant_id, snapshot_id, status, allowed_tables, restored_rows, skipped_masked, operator)
    VALUES (p_tenant_id, p_snapshot_id, 'SUCCESS', to_jsonb(p_allowed_tables), v_total, v_skipped, p_operator);
    RETURN jsonb_build_object(
        'ok', true,
        'data', jsonb_build_object(
            'snapshotId', p_snapshot_id,
            'restoredRows', v_total,
            'skippedMaskedFields', v_skipped,
            'tables', v_tables
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.ops_snapshot_restore(bigint, bigint, jsonb, text[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ops_snapshot_restore(bigint, bigint, jsonb, text[], text) TO service_role;
