-- ============================================================================
-- 0074_cs_rpc：客服题库匹配、会话三级路由、AI 调用记录与微信客服账号
-- 约定：FAQ 命中直接回复并记录命中次数；未命中记录 AI 调用跳过并转人工，避免无凭据时静默失败；
--       会话按租户当日配额限制，消息与上下文按 session_id 归属。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.cs_faq_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_question TEXT := btrim(COALESCE(p_payload->>'question', ''));
    v_answer TEXT := btrim(COALESCE(p_payload->>'answer', ''));
    v_keywords JSONB := COALESCE(p_payload->'keywords', '[]'::jsonb);
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
BEGIN
    IF v_question = '' OR char_length(v_question) > 256 OR v_answer = '' OR char_length(v_answer) > 4000
       OR jsonb_typeof(v_keywords) <> 'array' OR jsonb_array_length(v_keywords) > 20 OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '题库参数不合法');
    END IF;
    IF v_id IS NOT NULL THEN
        UPDATE cbos.cs_faq AS f
           SET question = v_question, answer = v_answer, keywords = v_keywords, status = v_status, updated_at = NOW()
         WHERE f.id = v_id AND f.tenant_id = p_tenant_id;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '题库条目不存在');
        END IF;
    ELSE
        INSERT INTO cbos.cs_faq (tenant_id, question, answer, keywords, status)
        VALUES (p_tenant_id, v_question, v_answer, v_keywords, v_status)
        RETURNING id INTO v_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'question', v_question));
END;
$$;

CREATE OR REPLACE FUNCTION public.cs_faq_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', f.id, 'question', f.question, 'answer', f.answer,
            'keywords', f.keywords, 'status', f.status, 'hitCount', f.hit_count
        ) ORDER BY f.hit_count DESC, f.id DESC)
        FROM cbos.cs_faq AS f WHERE f.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.cs_faq_match(p_tenant_id bigint, p_question text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_question TEXT := btrim(COALESCE(p_question, ''));
    v_row cbos.cs_faq%ROWTYPE;
BEGIN
    IF v_question = '' OR char_length(v_question) > 1000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '问题内容不合法');
    END IF;
    SELECT * INTO v_row FROM cbos.cs_faq AS f
    WHERE f.tenant_id = p_tenant_id AND f.status = 1
      AND (strpos(v_question, f.question) > 0
           OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(f.keywords) AS k WHERE strpos(v_question, k.value) > 0))
    ORDER BY f.hit_count DESC, f.id ASC LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('hit', false, 'answer', NULL));
    END IF;
    UPDATE cbos.cs_faq SET hit_count = hit_count + 1 WHERE id = v_row.id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'hit', true, 'faqId', v_row.id, 'answer', v_row.answer
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.cs_session_open(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_customer_id BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_channel TEXT := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'channel', '')), ''), 'MINI_PROGRAM');
    v_quota INTEGER := COALESCE(NULLIF(p_payload->>'dailyQuota', '')::integer, 100);
    v_today_count INTEGER := 0;
    v_id BIGINT;
BEGIN
    IF v_channel NOT IN ('MINI_PROGRAM', 'WEB', 'WECHAT_CS') OR v_quota < 1 OR v_quota > 100000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '会话参数不合法');
    END IF;
    SELECT COUNT(*)::integer INTO v_today_count FROM cbos.cs_session AS s
    WHERE s.tenant_id = p_tenant_id AND (s.created_at AT TIME ZONE 'UTC')::date = (NOW() AT TIME ZONE 'UTC')::date;
    IF v_today_count >= v_quota THEN
        RETURN jsonb_build_object('ok', false, 'code', 'QUOTA_EXCEEDED', 'message', '客服会话当日配额已满');
    END IF;
    INSERT INTO cbos.cs_session (tenant_id, customer_id, channel, status, route_level)
    VALUES (p_tenant_id, v_customer_id, v_channel, 0, 'FAQ')
    RETURNING id INTO v_id;
    INSERT INTO cbos.cs_session_context (tenant_id, session_id, context_json)
    VALUES (p_tenant_id, v_id, COALESCE(p_payload->'context', '{}'::jsonb));
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('sessionId', v_id, 'routeLevel', 'FAQ'));
END;
$$;

CREATE OR REPLACE FUNCTION public.cs_message_append(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_session_id BIGINT := NULLIF(p_payload->>'sessionId', '')::bigint;
    v_content TEXT := btrim(COALESCE(p_payload->>'content', ''));
    v_sender TEXT := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'sender', '')), ''), 'CUSTOMER');
    v_session cbos.cs_session%ROWTYPE;
    v_match jsonb;
    v_route TEXT := 'FAQ';
    v_answer TEXT := NULL;
BEGIN
    IF v_session_id IS NULL OR v_content = '' OR char_length(v_content) > 4000
       OR v_sender NOT IN ('CUSTOMER', 'BOT', 'AGENT') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '消息参数不合法');
    END IF;
    SELECT * INTO v_session FROM cbos.cs_session AS s
    WHERE s.id = v_session_id AND s.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '会话不存在');
    END IF;
    IF v_session.status = 2 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '会话已关闭');
    END IF;
    INSERT INTO cbos.cs_message (tenant_id, session_id, sender, content, route_level)
    VALUES (p_tenant_id, v_session_id, v_sender, v_content, v_session.route_level);
    IF v_sender <> 'CUSTOMER' THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('routeLevel', v_session.route_level, 'answer', NULL));
    END IF;
    v_match := public.cs_faq_match(p_tenant_id, v_content);
    IF COALESCE(v_match->'data'->>'hit', 'false')::boolean THEN
        v_answer := v_match->'data'->>'answer';
        INSERT INTO cbos.cs_message (tenant_id, session_id, sender, content, route_level)
        VALUES (p_tenant_id, v_session_id, 'BOT', v_answer, 'FAQ');
        UPDATE cbos.cs_session SET route_level = 'FAQ', updated_at = NOW() WHERE id = v_session_id;
    ELSE
        v_route := 'HUMAN';
        INSERT INTO cbos.ai_call_record (tenant_id, session_id, status, reason)
        VALUES (p_tenant_id, v_session_id, 'SKIPPED', 'AI_NOT_CONFIGURED');
        UPDATE cbos.cs_session SET status = 1, route_level = 'HUMAN', updated_at = NOW() WHERE id = v_session_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'routeLevel', v_route, 'answer', v_answer
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.cs_ai_call_record_add(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_session_id BIGINT := NULLIF(p_payload->>'sessionId', '')::bigint;
    v_status TEXT := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'status', '')), ''), 'SUCCESS');
BEGIN
    IF v_status NOT IN ('SUCCESS', 'FAILED', 'SKIPPED')
       OR COALESCE(NULLIF(p_payload->>'promptTokens', '')::integer, 0) < 0
       OR COALESCE(NULLIF(p_payload->>'completionTokens', '')::integer, 0) < 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', 'AI 调用记录参数不合法');
    END IF;
    INSERT INTO cbos.ai_call_record (tenant_id, session_id, prompt_tokens, completion_tokens, status, reason)
    VALUES (p_tenant_id, v_session_id,
            COALESCE(NULLIF(p_payload->>'promptTokens', '')::integer, 0),
            COALESCE(NULLIF(p_payload->>'completionTokens', '')::integer, 0),
            v_status, NULLIF(btrim(COALESCE(p_payload->>'reason', '')), ''));
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('status', v_status));
END;
$$;

CREATE OR REPLACE FUNCTION public.wx_cs_account_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_kfid TEXT := NULLIF(btrim(COALESCE(p_payload->>'openKfid', '')), '');
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
BEGIN
    IF v_kfid IS NULL OR v_name = '' OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '微信客服账号参数不合法');
    END IF;
    INSERT INTO cbos.wx_cs_account (tenant_id, open_kfid, name, status)
    VALUES (p_tenant_id, v_kfid, v_name, v_status)
    ON CONFLICT (tenant_id, open_kfid) DO UPDATE
        SET name = EXCLUDED.name, status = EXCLUDED.status, updated_at = NOW();
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('openKfid', v_kfid, 'name', v_name));
END;
$$;

CREATE OR REPLACE FUNCTION public.wx_cs_account_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', a.id, 'openKfid', a.open_kfid, 'name', a.name, 'status', a.status
        ) ORDER BY a.id DESC)
        FROM cbos.wx_cs_account AS a WHERE a.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.cs_session_list(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', s.id, 'customerId', s.customer_id, 'channel', s.channel,
            'status', s.status, 'routeLevel', s.route_level,
            'createdAt', to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY s.id DESC)
        FROM (
            SELECT * FROM cbos.cs_session WHERE tenant_id = p_tenant_id
            ORDER BY id DESC LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100)
        ) AS s
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.cs_message_list(p_tenant_id bigint, p_session_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', m.id, 'sender', m.sender, 'content', m.content, 'routeLevel', m.route_level,
            'createdAt', to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY m.id ASC)
        FROM cbos.cs_message AS m
        WHERE m.tenant_id = p_tenant_id AND m.session_id = p_session_id
    ), '[]'::jsonb))
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'cs_faq_upsert(bigint, jsonb)',
        'cs_faq_list(bigint)',
        'cs_faq_match(bigint, text)',
        'cs_session_open(bigint, jsonb)',
        'cs_message_append(bigint, jsonb)',
        'cs_ai_call_record_add(bigint, jsonb)',
        'wx_cs_account_upsert(bigint, jsonb)',
        'wx_cs_account_list(bigint)',
        'cs_session_list(bigint, integer)',
        'cs_message_list(bigint, bigint)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
