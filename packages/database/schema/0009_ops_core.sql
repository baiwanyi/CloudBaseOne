-- ============================================================================
-- 0009_ops_core：运维日志表、运维 RPC、清理与保留期最终态
-- 归纳来源：0030_ops_domain、0031_ops_rpc、0032_ops_cleanup_rpc、0033_ops_retention
-- 约束：按文件名升序执行；租户归属表启用 FORCE RLS，RPC 为 SECURITY DEFINER 且仅授 service_role；
--       业务查询一律参数化，禁止 SQL 拼接，tenant_id 由云函数按登录会话推导。
-- ============================================================================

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

-- ============================================================================
-- 0031_ops_rpc：运维域 RPC（快照元数据流转、操作日志写入/查询/详情脱敏、导出审计）
-- 复用约定：云函数经 RdbService.rpc 调用；所有函数参数化查询，p_tenant_id 由服务端身份推导。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；
--       变更 Diff 写入与读取双重掩码；日志查询窗口最长 90 天；快照状态机 CAS 防并发。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行；快照同状态重复迁移按幂等处理。
-- ============================================================================

CREATE OR REPLACE FUNCTION public._ops_mask_jsonb(p_value jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog
AS $$
DECLARE
    v_key text;
    v_child jsonb;
    v_result jsonb := '{}'::jsonb;
    v_sensitive boolean;
BEGIN
    IF p_value IS NULL THEN
        RETURN NULL;
    END IF;
    IF jsonb_typeof(p_value) = 'object' THEN
        FOR v_key, v_child IN SELECT key, value FROM jsonb_each(p_value) LOOP
            v_sensitive := lower(v_key) ~ '(password|passwd|pwd|token|secret|api_?key|authorization|credential|id_?card|phone|mobile|openid|unionid)';
            IF v_sensitive THEN
                v_result := v_result || jsonb_build_object(v_key, '***');
            ELSE
                v_result := v_result || jsonb_build_object(v_key, public._ops_mask_jsonb(v_child));
            END IF;
        END LOOP;
        RETURN v_result;
    END IF;
    IF jsonb_typeof(p_value) = 'array' THEN
        RETURN COALESCE((
            SELECT jsonb_agg(public._ops_mask_jsonb(e) ORDER BY ord)
            FROM jsonb_array_elements(p_value) WITH ORDINALITY AS t(e, ord)
        ), '[]'::jsonb);
    END IF;
    RETURN p_value;
END;
$$;

CREATE OR REPLACE FUNCTION public._ops_iso_ts(p_ts timestamptz)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
    SELECT CASE
        WHEN p_ts IS NULL THEN NULL
        ELSE to_char(p_ts AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    END
$$;

CREATE OR REPLACE FUNCTION public._ops_snapshot_json(p_snapshot cbos.data_snapshot)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', p_snapshot.id,
        'type', p_snapshot.type,
        'name', p_snapshot.name,
        'description', p_snapshot.description,
        'storageKey', p_snapshot.storage_key,
        'fileSizeBytes', p_snapshot.file_size_bytes,
        'status', p_snapshot.status,
        'expiredAt', public._ops_iso_ts(p_snapshot.expired_at),
        'createdAt', public._ops_iso_ts(p_snapshot.created_at),
        'createdBy', p_snapshot.created_by
    )
$$;

CREATE OR REPLACE FUNCTION public.operation_log_insert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_type text := COALESCE(NULLIF(btrim(COALESCE(v_payload->>'type', '')), ''), 'operation');
    v_user_id text := NULLIF(btrim(COALESCE(v_payload->>'userId', '')), '');
    v_user_name text := NULLIF(btrim(COALESCE(v_payload->>'userName', '')), '');
    v_module text := COALESCE(btrim(COALESCE(v_payload->>'module', '')), '');
    v_action text := COALESCE(btrim(COALESCE(v_payload->>'action', '')), '');
    v_target_id text := NULLIF(btrim(COALESCE(v_payload->>'targetId', '')), '');
    v_api_method text := NULLIF(btrim(COALESCE(v_payload->>'apiMethod', '')), '');
    v_api_path text := NULLIF(btrim(COALESCE(v_payload->>'apiPath', '')), '');
    v_page_url text := NULLIF(btrim(COALESCE(v_payload->>'pageUrl', '')), '');
    v_ip text := NULLIF(btrim(COALESCE(v_payload->>'ip', '')), '');
    v_message text := COALESCE(v_payload->>'message', '');
    v_before jsonb;
    v_after jsonb;
    v_new_id bigint;
BEGIN
    IF v_type NOT IN ('operation', 'error', 'security') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '日志类型不合法');
    END IF;
    IF (v_payload ? 'beforeJson' AND jsonb_typeof(v_payload->'beforeJson') NOT IN ('object', 'null'))
        OR (v_payload ? 'afterJson' AND jsonb_typeof(v_payload->'afterJson') NOT IN ('object', 'null')) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '变更前后数据须为对象');
    END IF;
    IF length(COALESCE(v_user_id, '')) > 128 OR length(COALESCE(v_user_name, '')) > 128
        OR length(v_module) > 128 OR length(v_action) > 128 OR length(COALESCE(v_target_id, '')) > 128
        OR length(COALESCE(v_api_method, '')) > 16 OR length(COALESCE(v_api_path, '')) > 512
        OR length(COALESCE(v_page_url, '')) > 512 OR length(COALESCE(v_ip, '')) > 64
        OR length(v_message) > 2000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '日志字段长度超出限制');
    END IF;
    IF v_payload ? 'beforeJson' AND jsonb_typeof(v_payload->'beforeJson') = 'object' THEN
        v_before := public._ops_mask_jsonb(v_payload->'beforeJson');
    END IF;
    IF v_payload ? 'afterJson' AND jsonb_typeof(v_payload->'afterJson') = 'object' THEN
        v_after := public._ops_mask_jsonb(v_payload->'afterJson');
    END IF;
    INSERT INTO cbos.operation_log
        (tenant_id, type, user_id, user_name, module, action, target_id, api_method, api_path, page_url, ip, before_json, after_json, message)
    VALUES
        (p_tenant_id, v_type, v_user_id, v_user_name, v_module, v_action, v_target_id, v_api_method, v_api_path, v_page_url, v_ip, v_before, v_after, v_message)
    RETURNING id INTO v_new_id;
    RETURN jsonb_build_object('ok', true, 'id', v_new_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.operation_log_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_type text := NULLIF(btrim(COALESCE(v_query->>'type', '')), '');
    v_keyword text := btrim(COALESCE(v_query->>'keyword', ''));
    v_user_id text := NULLIF(btrim(COALESCE(v_query->>'userId', '')), '');
    v_ip text := NULLIF(btrim(COALESCE(v_query->>'ip', '')), '');
    v_page integer := GREATEST(COALESCE(NULLIF(v_query->>'page', '')::integer, 1), 1);
    v_page_size integer := LEAST(GREATEST(COALESCE(NULLIF(v_query->>'pageSize', '')::integer, 20), 1), 10000);
    v_from_ms bigint := NULLIF(v_query->>'fromTime', '')::bigint;
    v_to_ms bigint := NULLIF(v_query->>'toTime', '')::bigint;
    v_from timestamptz;
    v_to timestamptz;
    v_result jsonb;
BEGIN
    IF v_type IS NOT NULL AND v_type NOT IN ('operation', 'error', 'security') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '日志类型不合法');
    END IF;
    IF (v_from_ms IS NOT NULL AND v_from_ms <= 0) OR (v_to_ms IS NOT NULL AND v_to_ms <= 0) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '时间范围不合法');
    END IF;
    IF v_from_ms IS NOT NULL AND v_to_ms IS NOT NULL AND v_from_ms > v_to_ms THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '时间范围不合法');
    END IF;
    v_from := CASE WHEN v_from_ms IS NULL THEN NULL ELSE to_timestamp(v_from_ms / 1000.0) END;
    v_to := CASE WHEN v_to_ms IS NULL THEN NULL ELSE to_timestamp(v_to_ms / 1000.0) END;
    IF v_from IS NULL AND v_to IS NULL THEN
        v_to := NOW();
        v_from := NOW() - INTERVAL '90 days';
    ELSIF v_from IS NULL THEN
        v_from := v_to - INTERVAL '90 days';
    ELSIF v_to IS NULL THEN
        v_to := v_from + INTERVAL '90 days';
    END IF;
    IF v_to > v_from + INTERVAL '90 days' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '日志查询时间跨度不能超过 90 天');
    END IF;

    WITH filtered AS (
        SELECT l.id, l.created_at
        FROM cbos.operation_log AS l
        WHERE l.tenant_id = p_tenant_id
          AND (v_type IS NULL OR l.type = v_type)
          AND (
              v_keyword = ''
              OR position(lower(v_keyword) IN lower(l.module)) > 0
              OR position(lower(v_keyword) IN lower(l.action)) > 0
              OR position(lower(v_keyword) IN lower(COALESCE(l.target_id, ''))) > 0
              OR position(lower(v_keyword) IN lower(l.message)) > 0
          )
          AND (v_user_id IS NULL OR l.user_id = v_user_id)
          AND (v_ip IS NULL OR l.ip = v_ip)
          AND l.created_at >= v_from
          AND l.created_at <= v_to
    ), paged AS (
        SELECT id
        FROM filtered
        ORDER BY created_at DESC, id DESC
        LIMIT v_page_size OFFSET GREATEST(v_page - 1, 0) * v_page_size
    )
    SELECT jsonb_build_object(
        'total', (SELECT count(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size,
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', l.id,
                'type', l.type,
                'userId', l.user_id,
                'userName', l.user_name,
                'module', l.module,
                'action', l.action,
                'targetId', l.target_id,
                'apiMethod', l.api_method,
                'apiPath', l.api_path,
                'pageUrl', l.page_url,
                'ip', l.ip,
                'message', l.message,
                'createdAt', public._ops_iso_ts(l.created_at)
            ) ORDER BY l.created_at DESC, l.id DESC)
            FROM paged AS pg
            JOIN cbos.operation_log AS l ON l.id = pg.id
        ), '[]'::jsonb)
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.operation_log_get(p_tenant_id bigint, p_log_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', l.id,
        'type', l.type,
        'userId', l.user_id,
        'userName', l.user_name,
        'module', l.module,
        'action', l.action,
        'targetId', l.target_id,
        'apiMethod', l.api_method,
        'apiPath', l.api_path,
        'pageUrl', l.page_url,
        'ip', l.ip,
        'beforeJson', CASE WHEN l.before_json IS NULL THEN NULL ELSE public._ops_mask_jsonb(l.before_json) END,
        'afterJson', CASE WHEN l.after_json IS NULL THEN NULL ELSE public._ops_mask_jsonb(l.after_json) END,
        'message', l.message,
        'createdAt', public._ops_iso_ts(l.created_at)
    )
    FROM cbos.operation_log AS l
    WHERE l.tenant_id = p_tenant_id AND l.id = p_log_id
$$;

CREATE OR REPLACE FUNCTION public.log_export_audit_create(
    p_tenant_id bigint,
    p_operator_id text,
    p_filter jsonb,
    p_row_count integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_operator text := btrim(COALESCE(p_operator_id, ''));
    v_filter jsonb := COALESCE(p_filter, '{}'::jsonb);
    v_new_id bigint;
BEGIN
    IF v_operator = '' OR length(v_operator) > 128 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '导出操作人不合法');
    END IF;
    IF jsonb_typeof(v_filter) <> 'object' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '导出筛选条件须为对象');
    END IF;
    v_filter := public._ops_mask_jsonb(v_filter);
    IF octet_length(v_filter::text) > 4096 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '导出筛选条件过大');
    END IF;
    IF p_row_count IS NULL OR p_row_count < 0 OR p_row_count > 10000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '导出行数不合法');
    END IF;
    INSERT INTO cbos.log_export_audit (tenant_id, operator_id, filter_json, row_count)
    VALUES (p_tenant_id, v_operator, v_filter, p_row_count)
    RETURNING id INTO v_new_id;
    RETURN jsonb_build_object('ok', true, 'id', v_new_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.data_snapshot_create(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_type text := COALESCE(NULLIF(btrim(COALESCE(v_payload->>'type', '')), ''), 'MANUAL');
    v_name text := btrim(COALESCE(v_payload->>'name', ''));
    v_description text := NULLIF(btrim(COALESCE(v_payload->>'description', '')), '');
    v_created_by text := NULLIF(btrim(COALESCE(v_payload->>'createdBy', '')), '');
    v_expired_ms bigint := NULLIF(v_payload->>'expiredAt', '')::bigint;
    v_expired_at timestamptz;
    v_retention_days integer;
    v_row cbos.data_snapshot%ROWTYPE;
BEGIN
    IF v_type NOT IN ('MANUAL', 'DAILY') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '快照类型不合法');
    END IF;
    IF v_name = '' OR length(v_name) > 128 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '快照名称不能为空且不超过 128 字符');
    END IF;
    IF length(COALESCE(v_description, '')) > 500 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '快照描述不能超过 500 字符');
    END IF;
    IF length(COALESCE(v_created_by, '')) > 128 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '创建人不合法');
    END IF;
    IF v_expired_ms IS NOT NULL AND v_expired_ms <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '过期时间不合法');
    END IF;
    SELECT CASE
        WHEN c.config_value ~ '^[0-9]{1,4}$' AND c.config_value::integer BETWEEN 1 AND 3650
            THEN c.config_value::integer
        ELSE 30
    END INTO v_retention_days
    FROM cbos.system_config AS c
    WHERE c.tenant_id = p_tenant_id AND c.config_key = 'snapshot_retention_days' AND c.status = 1;
    IF v_retention_days IS NULL THEN
        v_retention_days := 30;
    END IF;
    v_expired_at := COALESCE(to_timestamp(v_expired_ms / 1000.0), NOW() + (v_retention_days * INTERVAL '1 day'));
    IF v_expired_at <= NOW() THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '过期时间必须晚于当前时间');
    END IF;
    INSERT INTO cbos.data_snapshot (tenant_id, type, name, description, status, expired_at, created_by)
    VALUES (p_tenant_id, v_type, v_name, v_description, 'CREATING', v_expired_at, v_created_by)
    RETURNING * INTO v_row;
    RETURN jsonb_build_object('ok', true, 'item', public._ops_snapshot_json(v_row));
END;
$$;

CREATE OR REPLACE FUNCTION public.data_snapshot_mark(
    p_tenant_id bigint,
    p_snapshot_id bigint,
    p_status text,
    p_storage_key text,
    p_file_size_bytes bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_status text := upper(btrim(COALESCE(p_status, '')));
    v_storage_key text := NULLIF(btrim(COALESCE(p_storage_key, '')), '');
    v_size bigint := COALESCE(p_file_size_bytes, 0);
    v_row cbos.data_snapshot%ROWTYPE;
    v_new cbos.data_snapshot%ROWTYPE;
BEGIN
    IF v_status NOT IN ('READY', 'FAILED') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '目标状态不合法');
    END IF;
    IF v_size < 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '快照大小不合法');
    END IF;
    IF length(COALESCE(v_storage_key, '')) > 512 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '快照对象键不合法');
    END IF;
    IF v_status = 'READY' AND v_storage_key IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', 'READY 状态必须提供快照对象键');
    END IF;
    SELECT * INTO v_row
    FROM cbos.data_snapshot AS s
    WHERE s.tenant_id = p_tenant_id AND s.id = p_snapshot_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '快照不存在');
    END IF;
    IF v_row.status = v_status
        AND v_row.storage_key IS NOT DISTINCT FROM v_storage_key
        AND v_row.file_size_bytes = v_size THEN
        RETURN jsonb_build_object('ok', true, 'item', public._ops_snapshot_json(v_row), 'changed', false);
    END IF;
    IF v_row.status <> 'CREATING' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '当前快照状态不可迁移');
    END IF;
    UPDATE cbos.data_snapshot AS s
    SET status = v_status,
        storage_key = CASE WHEN v_status = 'READY' THEN v_storage_key ELSE NULL END,
        file_size_bytes = CASE WHEN v_status = 'READY' THEN v_size ELSE 0 END
    WHERE s.id = v_row.id
    RETURNING * INTO v_new;
    RETURN jsonb_build_object('ok', true, 'item', public._ops_snapshot_json(v_new), 'changed', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.data_snapshot_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_status text := NULLIF(btrim(COALESCE(v_query->>'status', '')), '');
    v_type text := NULLIF(btrim(COALESCE(v_query->>'type', '')), '');
    v_page integer := GREATEST(COALESCE(NULLIF(v_query->>'page', '')::integer, 1), 1);
    v_page_size integer := LEAST(GREATEST(COALESCE(NULLIF(v_query->>'pageSize', '')::integer, 20), 1), 100);
    v_result jsonb;
BEGIN
    IF v_status IS NOT NULL AND v_status NOT IN ('CREATING', 'READY', 'FAILED', 'DELETED') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '快照状态不合法');
    END IF;
    IF v_type IS NOT NULL AND v_type NOT IN ('MANUAL', 'DAILY') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '快照类型不合法');
    END IF;
    WITH filtered AS (
        SELECT s.id, s.created_at
        FROM cbos.data_snapshot AS s
        WHERE s.tenant_id = p_tenant_id
          AND (v_status IS NULL OR s.status = v_status)
          AND (v_type IS NULL OR s.type = v_type)
    ), paged AS (
        SELECT id
        FROM filtered
        ORDER BY created_at DESC, id DESC
        LIMIT v_page_size OFFSET GREATEST(v_page - 1, 0) * v_page_size
    )
    SELECT jsonb_build_object(
        'total', (SELECT count(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size,
        'items', COALESCE((
            SELECT jsonb_agg(public._ops_snapshot_json(s) ORDER BY s.created_at DESC, s.id DESC)
            FROM paged AS pg
            JOIN cbos.data_snapshot AS s ON s.id = pg.id
        ), '[]'::jsonb)
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.data_snapshot_get(p_tenant_id bigint, p_snapshot_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT public._ops_snapshot_json(s)
    FROM cbos.data_snapshot AS s
    WHERE s.tenant_id = p_tenant_id AND s.id = p_snapshot_id
$$;

CREATE OR REPLACE FUNCTION public.data_snapshot_delete(p_tenant_id bigint, p_snapshot_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_row cbos.data_snapshot%ROWTYPE;
BEGIN
    IF p_snapshot_id IS NULL OR p_snapshot_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '快照不存在');
    END IF;
    SELECT * INTO v_row
    FROM cbos.data_snapshot AS s
    WHERE s.tenant_id = p_tenant_id AND s.id = p_snapshot_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '快照不存在');
    END IF;
    IF v_row.status = 'DELETED' THEN
        RETURN jsonb_build_object('ok', true, 'storageKey', v_row.storage_key, 'alreadyDeleted', true);
    END IF;
    UPDATE cbos.data_snapshot AS s
    SET status = 'DELETED'
    WHERE s.id = v_row.id;
    RETURN jsonb_build_object('ok', true, 'storageKey', v_row.storage_key, 'alreadyDeleted', false);
END;
$$;

-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
REVOKE ALL ON FUNCTION public._ops_mask_jsonb(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._ops_iso_ts(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._ops_snapshot_json(cbos.data_snapshot) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.operation_log_insert(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.operation_log_list(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.operation_log_get(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.log_export_audit_create(bigint, text, jsonb, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.data_snapshot_create(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.data_snapshot_mark(bigint, bigint, text, text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.data_snapshot_list(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.data_snapshot_get(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.data_snapshot_delete(bigint, bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public._ops_mask_jsonb(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public._ops_iso_ts(timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public._ops_snapshot_json(cbos.data_snapshot) TO service_role;
GRANT EXECUTE ON FUNCTION public.operation_log_insert(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.operation_log_list(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.operation_log_get(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.log_export_audit_create(bigint, text, jsonb, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.data_snapshot_create(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.data_snapshot_mark(bigint, bigint, text, text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.data_snapshot_list(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.data_snapshot_get(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.data_snapshot_delete(bigint, bigint) TO service_role;

-- ============================================================================
-- 0032_ops_cleanup_rpc：运维清理 RPC（操作日志保留期清理、过期快照对象与元数据清理）
-- 复用约定：由审计定时函数经 RdbService.rpc 调用；p_tenant_id 由调用方传入默认租户。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；仅按租户与时间条件删除。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行；删除返回受影响行数，可重复调用。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.operation_log_cleanup(p_tenant_id bigint, p_retention_days integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_deleted integer := 0;
BEGIN
    IF p_retention_days IS NULL OR p_retention_days < 1 OR p_retention_days > 3650 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '日志保留天数不合法');
    END IF;
    DELETE FROM cbos.operation_log AS l
    WHERE l.tenant_id = p_tenant_id
      AND l.created_at < NOW() - (p_retention_days * INTERVAL '1 day');
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN jsonb_build_object('ok', true, 'deleted', v_deleted);
END;
$$;

CREATE OR REPLACE FUNCTION public.ops_expired_snapshots(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
BEGIN
    RETURN jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', s.id, 'tenantId', s.tenant_id, 'storageKey', s.storage_key
        ) ORDER BY s.id)
        FROM (
            SELECT x.id, x.tenant_id, x.storage_key
            FROM cbos.data_snapshot AS x
            WHERE x.tenant_id = p_tenant_id
              AND (
                  x.status = 'DELETED'
                  OR (x.expired_at IS NOT NULL AND x.expired_at <= NOW())
              )
            ORDER BY x.id
            LIMIT v_limit
        ) AS s
    ), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.ops_purge_snapshots(p_tenant_id bigint, p_ids bigint[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_deleted integer := 0;
BEGIN
    IF p_ids IS NULL OR COALESCE(array_length(p_ids, 1), 0) = 0 THEN
        RETURN jsonb_build_object('ok', true, 'deleted', 0);
    END IF;
    IF array_length(p_ids, 1) > 100 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '单次清理快照数量超出上限');
    END IF;
    DELETE FROM cbos.data_snapshot AS s
    WHERE s.tenant_id = p_tenant_id
      AND s.id = ANY(p_ids)
      AND (
          s.status = 'DELETED'
          OR (s.expired_at IS NOT NULL AND s.expired_at <= NOW())
      );
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN jsonb_build_object('ok', true, 'deleted', v_deleted);
END;
$$;

REVOKE ALL ON FUNCTION public.operation_log_cleanup(bigint, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ops_expired_snapshots(bigint, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ops_purge_snapshots(bigint, bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.operation_log_cleanup(bigint, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.ops_expired_snapshots(bigint, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.ops_purge_snapshots(bigint, bigint[]) TO service_role;

-- ============================================================================
-- 0033_ops_retention：运维保留期读取 RPC（从 system_config 读取并校验日志/快照保留天数）
-- 复用约定：auditor 清理任务经 RdbService.rpc 调用；配置缺失、停用或越界时回落到默认值 90/30 天。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；只读不修改配置。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ops_retention_settings(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'logRetentionDays', COALESCE((
            SELECT CASE
                WHEN c.config_value ~ '^[0-9]{1,4}$' AND c.config_value::integer BETWEEN 1 AND 3650
                    THEN c.config_value::integer
                ELSE 90
            END
            FROM cbos.system_config AS c
            WHERE c.tenant_id = p_tenant_id AND c.config_key = 'log_retention_days' AND c.status = 1
        ), 90),
        'snapshotRetentionDays', COALESCE((
            SELECT CASE
                WHEN c.config_value ~ '^[0-9]{1,4}$' AND c.config_value::integer BETWEEN 1 AND 3650
                    THEN c.config_value::integer
                ELSE 30
            END
            FROM cbos.system_config AS c
            WHERE c.tenant_id = p_tenant_id AND c.config_key = 'snapshot_retention_days' AND c.status = 1
        ), 30)
    )
$$;

REVOKE ALL ON FUNCTION public.ops_retention_settings(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ops_retention_settings(bigint) TO service_role;
