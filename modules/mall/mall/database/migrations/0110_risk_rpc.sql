-- ============================================================================
-- 0059_risk_rpc：风控规则配置与告警触发/处理 RPC
-- 约定：同一规则与对象在存在待处理告警时重复触发幂等；告警处理后的对象可再次触发新告警。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.risk_rule_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_code TEXT := NULLIF(btrim(COALESCE(p_payload->>'code', '')), '');
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_metric TEXT := NULLIF(btrim(COALESCE(p_payload->>'metric', '')), '');
    v_threshold BIGINT := NULLIF(p_payload->>'thresholdValue', '')::bigint;
    v_window INTEGER := COALESCE(NULLIF(p_payload->>'windowMinutes', '')::integer, 60);
    v_action TEXT := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'action', '')), ''), 'ALERT');
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
    v_id BIGINT;
BEGIN
    IF v_code IS NULL OR v_code !~ '^[A-Za-z0-9_-]{2,64}$' OR v_name = '' OR char_length(v_name) > 128
       OR v_metric NOT IN ('LOGIN_FAIL', 'REFUND_COUNT', 'ORDER_CANCEL')
       OR v_threshold IS NULL OR v_threshold <= 0 OR v_window < 1 OR v_window > 10080
       OR v_action NOT IN ('ALERT', 'FREEZE') OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '风控规则参数不合法');
    END IF;
    INSERT INTO cbos.risk_rule (tenant_id, code, name, metric, threshold_value, window_minutes, action, status)
    VALUES (p_tenant_id, v_code, v_name, v_metric, v_threshold, v_window, v_action, v_status)
    ON CONFLICT (tenant_id, code) DO UPDATE
        SET name = EXCLUDED.name, metric = EXCLUDED.metric, threshold_value = EXCLUDED.threshold_value,
            window_minutes = EXCLUDED.window_minutes, action = EXCLUDED.action,
            status = EXCLUDED.status, updated_at = NOW()
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'code', v_code, 'action', v_action));
END;
$$;

CREATE OR REPLACE FUNCTION public.risk_rule_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', r.id, 'code', r.code, 'name', r.name, 'metric', r.metric,
            'thresholdValue', r.threshold_value, 'windowMinutes', r.window_minutes,
            'action', r.action, 'status', r.status
        ) ORDER BY r.id DESC)
        FROM cbos.risk_rule AS r WHERE r.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.risk_alert_raise(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_rule_id BIGINT := NULLIF(p_payload->>'ruleId', '')::bigint;
    v_subject_type TEXT := NULLIF(btrim(COALESCE(p_payload->>'subjectType', '')), '');
    v_subject_id BIGINT := NULLIF(p_payload->>'subjectId', '')::bigint;
    v_detail JSONB := COALESCE(p_payload->'detail', '{}'::jsonb);
    v_rule cbos.risk_rule%ROWTYPE;
    v_id BIGINT;
BEGIN
    IF v_rule_id IS NULL OR v_subject_id IS NULL OR v_subject_type NOT IN ('USER', 'CUSTOMER', 'STORE')
       OR jsonb_typeof(v_detail) <> 'object' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '告警参数不合法');
    END IF;
    SELECT * INTO v_rule FROM cbos.risk_rule AS r
    WHERE r.id = v_rule_id AND r.tenant_id = p_tenant_id AND r.status = 1;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '风控规则不存在或已停用');
    END IF;
    INSERT INTO cbos.risk_alert (tenant_id, rule_id, subject_type, subject_id, detail_json)
    VALUES (p_tenant_id, v_rule_id, v_subject_type, v_subject_id, v_detail)
    ON CONFLICT (tenant_id, rule_id, subject_type, subject_id) WHERE status = 0 DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'status', 0, 'action', v_rule.action, 'isIdempotent', true
        ));
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'status', 0, 'action', v_rule.action, 'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.risk_alert_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_status SMALLINT := NULLIF(v_query->>'status', '')::smallint;
    v_page INTEGER := GREATEST(COALESCE(NULLIF(v_query->>'page', '')::integer, 1), 1);
    v_page_size INTEGER := LEAST(GREATEST(COALESCE(NULLIF(v_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_result jsonb;
BEGIN
    IF v_status IS NOT NULL AND v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '告警状态不合法');
    END IF;
    WITH filtered AS (
        SELECT a.* FROM cbos.risk_alert AS a
        WHERE a.tenant_id = p_tenant_id AND (v_status IS NULL OR a.status = v_status)
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', a.id, 'ruleId', a.rule_id, 'subjectType', a.subject_type, 'subjectId', a.subject_id,
                'detailJson', a.detail_json, 'status', a.status, 'handledBy', a.handled_by,
                'createdAt', to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY a.created_at DESC, a.id DESC)
            FROM (SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset) AS a
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.risk_alert_handle(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_handled_by TEXT := LEFT(btrim(COALESCE(p_payload->>'handledBy', '')), 128);
BEGIN
    IF v_id IS NULL OR v_handled_by = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '处理参数不完整');
    END IF;
    UPDATE cbos.risk_alert AS a
       SET status = 1, handled_by = v_handled_by, handled_at = NOW()
     WHERE a.id = v_id AND a.tenant_id = p_tenant_id AND a.status = 0;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '告警不存在或已处理');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'status', 1));
END;
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'risk_rule_upsert(bigint, jsonb)',
        'risk_rule_list(bigint)',
        'risk_alert_raise(bigint, jsonb)',
        'risk_alert_list(bigint, jsonb)',
        'risk_alert_handle(bigint, jsonb)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
