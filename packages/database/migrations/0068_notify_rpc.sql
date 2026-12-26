-- ============================================================================
-- 0021_notify_rpc：通知模板管理、幂等发送登记、记录查询与状态流转 RPC
-- 复用约定：云函数经 RdbService.rpc 调用；p_tenant_id 由服务端身份推导，禁止客户端传入。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；发送按业务幂等键去重。
-- 约束：记录仅允许 PENDING→SENT/FAILED 与 FAILED→PENDING（重试）；状态变更同步 updated_at。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.notify_template_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE(jsonb_agg(jsonb_build_object(
        'id', t.id, 'templateKey', t.template_key, 'title', t.title, 'channel', t.channel,
        'providerTemplateId', t.provider_template_id, 'content', t.content, 'enabled', t.enabled,
        'version', t.version,
        'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY t.template_key), '[]'::jsonb))
    FROM cbos.notify_template_config AS t
    WHERE t.tenant_id = p_tenant_id
$$;

CREATE OR REPLACE FUNCTION public.notify_template_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_key text := btrim(COALESCE(v_payload->>'templateKey', ''));
    v_title text := btrim(COALESCE(v_payload->>'title', ''));
    v_channel text := COALESCE(NULLIF(btrim(COALESCE(v_payload->>'channel', '')), ''), 'SUBSCRIBE');
    v_provider text := LEFT(NULLIF(btrim(COALESCE(v_payload->>'providerTemplateId', '')), ''), 128);
    v_content text := LEFT(COALESCE(v_payload->>'content', ''), 4000);
    v_enabled_raw text := lower(COALESCE(v_payload->>'enabled', 'true'));
    v_enabled boolean;
    v_row cbos.notify_template_config%ROWTYPE;
BEGIN
    IF v_key !~ '^[a-z0-9_.-]{2,64}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TEMPLATE_KEY', 'message', '模板标识不合法');
    END IF;
    IF v_title = '' OR char_length(v_title) > 128 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TITLE', 'message', '模板标题不能为空且不超过 128 字');
    END IF;
    IF v_channel NOT IN ('SUBSCRIBE', 'IN_APP') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_CHANNEL', 'message', '通知渠道不合法');
    END IF;
    IF v_enabled_raw IN ('true', '1') THEN
        v_enabled := TRUE;
    ELSIF v_enabled_raw IN ('false', '0') THEN
        v_enabled := FALSE;
    ELSE
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ENABLED', 'message', '启用标记不合法');
    END IF;
    INSERT INTO cbos.notify_template_config
        (tenant_id, template_key, title, channel, provider_template_id, content, enabled)
    VALUES (p_tenant_id, v_key, v_title, v_channel, v_provider, v_content, v_enabled)
    ON CONFLICT (tenant_id, template_key) DO UPDATE SET
        title = EXCLUDED.title,
        channel = EXCLUDED.channel,
        provider_template_id = EXCLUDED.provider_template_id,
        content = EXCLUDED.content,
        enabled = EXCLUDED.enabled,
        version = cbos.notify_template_config.version + 1,
        updated_at = NOW()
    RETURNING * INTO v_row;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_row.id, 'templateKey', v_row.template_key, 'version', v_row.version,
        'enabled', v_row.enabled, 'channel', v_row.channel
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_send(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_biz_key text := btrim(COALESCE(v_payload->>'bizKey', ''));
    v_template_key text := btrim(COALESCE(v_payload->>'templateKey', ''));
    v_recipient text := btrim(COALESCE(v_payload->>'recipient', ''));
    v_data jsonb := COALESCE(v_payload->'payload', '{}'::jsonb);
    v_id bigint;
    v_record cbos.notification_record%ROWTYPE;
BEGIN
    IF v_biz_key !~ '^[A-Za-z0-9_.:-]{1,96}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_BIZ_KEY', 'message', '业务幂等键不合法');
    END IF;
    IF v_template_key !~ '^[a-z0-9_.-]{2,64}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TEMPLATE_KEY', 'message', '模板标识不合法');
    END IF;
    IF v_recipient !~ '^[A-Za-z0-9_-]{1,64}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_RECIPIENT', 'message', '接收人不合法');
    END IF;
    IF jsonb_typeof(v_data) <> 'object' OR octet_length(v_data::text) > 8192 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_DATA', 'message', '模板数据不合法或超出大小限制');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.notify_template_config AS t
        WHERE t.tenant_id = p_tenant_id AND t.template_key = v_template_key AND t.enabled
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'TEMPLATE_UNAVAILABLE', 'message', '通知模板不存在或已停用');
    END IF;
    INSERT INTO cbos.notification_record (tenant_id, biz_key, template_key, recipient, payload)
    VALUES (p_tenant_id, v_biz_key, v_template_key, v_recipient, v_data)
    ON CONFLICT (tenant_id, biz_key, template_key, recipient) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
        SELECT * INTO v_record FROM cbos.notification_record AS r
        WHERE r.tenant_id = p_tenant_id AND r.biz_key = v_biz_key
          AND r.template_key = v_template_key AND r.recipient = v_recipient
        LIMIT 1;
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'recordId', v_record.id, 'status', v_record.status, 'isIdempotent', true
        ));
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'recordId', v_id, 'status', 'PENDING', 'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.notification_records(p_tenant_id bigint, p_query jsonb)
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
    v_status text := NULLIF(p_query->>'status', '');
    v_keyword text := btrim(COALESCE(p_query->>'keyword', ''));
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT r.* FROM cbos.notification_record AS r
        WHERE r.tenant_id = p_tenant_id
          AND (v_status IS NULL OR r.status = v_status)
          AND (v_keyword = '' OR position(lower(v_keyword) IN lower(r.biz_key)) > 0
               OR position(lower(v_keyword) IN lower(r.template_key)) > 0
               OR position(lower(v_keyword) IN lower(r.recipient)) > 0)
    ), paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id', r.id, 'bizKey', r.biz_key, 'templateKey', r.template_key, 'recipient', r.recipient,
            'payload', r.payload, 'status', r.status, 'retryCount', r.retry_count,
            'lastError', r.last_error,
            'sentAt', to_char(r.sent_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'createdAt', to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'updatedAt', to_char(r.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY r.created_at DESC, r.id DESC) FROM paged AS r), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_record_mark(
    p_tenant_id bigint,
    p_id bigint,
    p_status text,
    p_error text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_status text := btrim(COALESCE(p_status, ''));
    v_error text := LEFT(NULLIF(btrim(COALESCE(p_error, '')), ''), 500);
    v_record cbos.notification_record%ROWTYPE;
BEGIN
    IF p_id IS NULL OR v_status NOT IN ('SENT', 'FAILED') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '通知状态不合法');
    END IF;
    SELECT * INTO v_record FROM cbos.notification_record AS r
    WHERE r.tenant_id = p_tenant_id AND r.id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '通知记录不存在');
    END IF;
    IF v_record.status <> 'PENDING' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '当前状态不允许更新发送结果');
    END IF;
    UPDATE cbos.notification_record AS r
    SET status = v_status,
        last_error = CASE WHEN v_status = 'FAILED' THEN v_error ELSE NULL END,
        sent_at = CASE WHEN v_status = 'SENT' THEN NOW() ELSE NULL END,
        updated_at = NOW()
    WHERE r.tenant_id = p_tenant_id AND r.id = p_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', p_id, 'status', v_status, 'retryCount', v_record.retry_count
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_record_retry(p_tenant_id bigint, p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_record cbos.notification_record%ROWTYPE;
BEGIN
    SELECT * INTO v_record FROM cbos.notification_record AS r
    WHERE r.tenant_id = p_tenant_id AND r.id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '通知记录不存在');
    END IF;
    IF v_record.status <> 'FAILED' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '仅失败记录可重试');
    END IF;
    UPDATE cbos.notification_record AS r
    SET status = 'PENDING', retry_count = r.retry_count + 1, last_error = NULL, updated_at = NOW()
    WHERE r.tenant_id = p_tenant_id AND r.id = p_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', p_id, 'status', 'PENDING', 'retryCount', v_record.retry_count + 1
    ));
END;
$$;

-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
REVOKE ALL ON FUNCTION public.notify_template_list (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.notify_template_upsert (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.notify_send (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.notification_records (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.notify_record_mark (bigint, bigint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.notify_record_retry (bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notify_template_list (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_template_upsert (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_send (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.notification_records (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_record_mark (bigint, bigint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_record_retry (bigint, bigint) TO service_role;
