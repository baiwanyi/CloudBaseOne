-- ============================================================================
-- 0082_terminal_ext_rpc：外向屏、离线补录、分级同步与外卖手工录入 RPC
-- 约定：离线与外卖导入均按唯一键幂等；外向屏状态按 version 递增推送，匿名 token 不含个人信息；
--       同步事件按 STRONG/DELAYED/READONLY 分级入队。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.display_bind_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_store_id BIGINT := NULLIF(p_payload->>'storeId', '')::bigint;
    v_token TEXT := NULLIF(btrim(COALESCE(p_payload->>'anonymousToken', '')), '');
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
    v_id BIGINT;
BEGIN
    IF v_store_id IS NULL OR v_token IS NULL OR char_length(v_token) > 64 OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '外向屏绑定参数不合法');
    END IF;
    INSERT INTO cbos.display_bind (tenant_id, store_id, anonymous_token, status)
    VALUES (p_tenant_id, v_store_id, v_token, v_status)
    ON CONFLICT (tenant_id, store_id) DO UPDATE
        SET anonymous_token = EXCLUDED.anonymous_token, status = EXCLUDED.status, updated_at = NOW()
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('storeId', v_store_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.display_bind_state(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_store_id BIGINT := NULLIF(p_payload->>'storeId', '')::bigint;
    v_state JSONB := COALESCE(p_payload->'state', '{}'::jsonb);
    v_row cbos.display_bind%ROWTYPE;
BEGIN
    IF v_store_id IS NULL OR jsonb_typeof(v_state) <> 'object' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '外向屏状态参数不合法');
    END IF;
    SELECT * INTO v_row FROM cbos.display_bind AS d
    WHERE d.tenant_id = p_tenant_id AND d.store_id = v_store_id AND d.status = 1 FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '外向屏未绑定');
    END IF;
    UPDATE cbos.display_bind AS d
       SET state_json = v_state, version = d.version + 1, updated_at = NOW()
     WHERE d.id = v_row.id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'storeId', v_store_id, 'version', v_row.version + 1, 'state', v_state
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.offline_draft_submit(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_event_id TEXT := NULLIF(btrim(COALESCE(p_payload->>'clientEventId', '')), '');
    v_existing cbos.offline_draft%ROWTYPE;
    v_id BIGINT;
BEGIN
    IF v_event_id IS NULL OR char_length(v_event_id) > 128 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '离线事件标识不合法');
    END IF;
    SELECT * INTO v_existing FROM cbos.offline_draft AS d
    WHERE d.tenant_id = p_tenant_id AND d.client_event_id = v_event_id;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_existing.id, 'status', v_existing.status, 'isIdempotent', true
        ));
    END IF;
    INSERT INTO cbos.offline_draft (tenant_id, client_event_id, payload_json)
    VALUES (p_tenant_id, v_event_id, COALESCE(p_payload->'payload', '{}'::jsonb))
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'status', 0, 'isIdempotent', false));
END;
$$;

CREATE OR REPLACE FUNCTION public.offline_draft_list(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', d.id, 'clientEventId', d.client_event_id, 'status', d.status,
            'errorReason', d.error_reason,
            'createdAt', to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY d.id ASC)
        FROM (
            SELECT * FROM cbos.offline_draft WHERE tenant_id = p_tenant_id
            ORDER BY id ASC LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100)
        ) AS d
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.offline_draft_resolve(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_status SMALLINT := NULLIF(p_payload->>'status', '')::smallint;
    v_reason TEXT := NULLIF(btrim(COALESCE(p_payload->>'errorReason', '')), '');
BEGIN
    IF v_id IS NULL OR v_status NOT IN (1, 2) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '补录处理参数不合法');
    END IF;
    UPDATE cbos.offline_draft AS d
       SET status = v_status, error_reason = v_reason, resolved_at = NOW()
     WHERE d.id = v_id AND d.tenant_id = p_tenant_id AND d.status = 0;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '补录单不存在或已处理');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'status', v_status));
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_event_push(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_entity_type TEXT := NULLIF(btrim(COALESCE(p_payload->>'entityType', '')), '');
    v_entity_id BIGINT := NULLIF(p_payload->>'entityId', '')::bigint;
    v_level TEXT := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'syncLevel', '')), ''), 'DELAYED');
    v_id BIGINT;
BEGIN
    IF v_entity_type NOT IN ('ORDER', 'PRODUCT', 'STOCK', 'MEMBER', 'PRICE') OR v_entity_id IS NULL
       OR v_level NOT IN ('STRONG', 'DELAYED', 'READONLY') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '同步事件参数不合法');
    END IF;
    INSERT INTO cbos.sync_event (tenant_id, entity_type, entity_id, sync_level, payload_json)
    VALUES (p_tenant_id, v_entity_type, v_entity_id, v_level, COALESCE(p_payload->'payload', '{}'::jsonb))
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'syncLevel', v_level));
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_event_status(p_tenant_id bigint, p_status smallint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', e.id, 'entityType', e.entity_type, 'entityId', e.entity_id,
            'syncLevel', e.sync_level, 'status', e.status
        ) ORDER BY e.id DESC)
        FROM (
            SELECT * FROM cbos.sync_event
            WHERE tenant_id = p_tenant_id AND (p_status IS NULL OR status = p_status)
            ORDER BY id DESC LIMIT 100
        ) AS e
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.takeout_order_import(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_channel TEXT := NULLIF(btrim(COALESCE(p_payload->>'channelCode', '')), '');
    v_external TEXT := NULLIF(btrim(COALESCE(p_payload->>'externalOrderNo', '')), '');
    v_amount BIGINT := NULLIF(p_payload->>'amountCents', '')::bigint;
    v_existing cbos.takeout_order%ROWTYPE;
    v_id BIGINT;
BEGIN
    IF v_channel IS NULL OR v_external IS NULL OR v_amount IS NULL OR v_amount < 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '外卖手工订单参数不合法');
    END IF;
    SELECT * INTO v_existing FROM cbos.takeout_order AS t
    WHERE t.tenant_id = p_tenant_id AND t.channel_code = v_channel AND t.external_order_no = v_external;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_existing.id, 'status', v_existing.status, 'isIdempotent', true
        ));
    END IF;
    INSERT INTO cbos.takeout_order (tenant_id, channel_code, external_order_no, amount_cents)
    VALUES (p_tenant_id, v_channel, v_external, v_amount)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'status', 'IMPORTED', 'isIdempotent', false));
END;
$$;

CREATE OR REPLACE FUNCTION public.takeout_order_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', t.id, 'channelCode', t.channel_code, 'externalOrderNo', t.external_order_no,
            'amountCents', t.amount_cents, 'status', t.status
        ) ORDER BY t.id DESC)
        FROM cbos.takeout_order AS t WHERE t.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'display_bind_upsert(bigint, jsonb)',
        'display_bind_state(bigint, jsonb)',
        'offline_draft_submit(bigint, jsonb)',
        'offline_draft_list(bigint, integer)',
        'offline_draft_resolve(bigint, jsonb)',
        'sync_event_push(bigint, jsonb)',
        'sync_event_status(bigint, smallint)',
        'takeout_order_import(bigint, jsonb)',
        'takeout_order_list(bigint)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
