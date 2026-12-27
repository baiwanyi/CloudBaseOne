-- ============================================================================
-- 0057_content_audit_rpc：敏感词检测与内容审核队列 RPC
-- 约定：sensitive_word_check 用 strpos 文本包含匹配，不拼接正则；命中 BLOCK 直接拒绝，REVIEW 转人工；
--       审核决定写前后值到 audit_diff_json，提交人与审批人不得同账号。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.sensitive_word_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_word TEXT := btrim(COALESCE(p_payload->>'word', ''));
    v_level TEXT := NULLIF(btrim(COALESCE(p_payload->>'level', '')), '');
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
    v_id BIGINT;
BEGIN
    IF v_word = '' OR char_length(v_word) > 64 OR v_level NOT IN ('BLOCK', 'REVIEW') OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '敏感词参数不合法');
    END IF;
    INSERT INTO cbos.sensitive_word (tenant_id, word, level, status)
    VALUES (p_tenant_id, v_word, v_level, v_status)
    ON CONFLICT (tenant_id, word) DO UPDATE
        SET level = EXCLUDED.level, status = EXCLUDED.status, updated_at = NOW()
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'word', v_word, 'level', v_level));
END;
$$;

CREATE OR REPLACE FUNCTION public.sensitive_word_delete(p_tenant_id bigint, p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    DELETE FROM cbos.sensitive_word WHERE tenant_id = p_tenant_id AND id = p_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_id, 'deleted', FOUND));
END;
$$;

CREATE OR REPLACE FUNCTION public.sensitive_word_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', w.id, 'word', w.word, 'level', w.level, 'status', w.status
        ) ORDER BY w.id DESC)
        FROM cbos.sensitive_word AS w WHERE w.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.sensitive_word_check(p_tenant_id bigint, p_text text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_text TEXT := COALESCE(p_text, '');
    v_hits JSONB;
    v_level TEXT := 'PASS';
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('word', w.word, 'level', w.level) ORDER BY w.id), '[]'::jsonb)
      INTO v_hits
      FROM (
          SELECT word, level, id FROM cbos.sensitive_word
          WHERE tenant_id = p_tenant_id AND status = 1 AND char_length(v_text) > 0
            AND strpos(v_text, word) > 0
          ORDER BY id LIMIT 20
      ) AS w;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_hits) AS h WHERE h->>'level' = 'BLOCK') THEN
        v_level := 'BLOCK';
    ELSIF jsonb_array_length(v_hits) > 0 THEN
        v_level := 'REVIEW';
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('level', v_level, 'hits', v_hits));
END;
$$;

CREATE OR REPLACE FUNCTION public.content_audit_submit(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_type TEXT := NULLIF(btrim(COALESCE(p_payload->>'refType', '')), '');
    v_ref_id BIGINT := NULLIF(p_payload->>'refId', '')::bigint;
    v_submit_by TEXT := LEFT(btrim(COALESCE(p_payload->>'submitBy', '')), 128);
    v_existing cbos.content_audit%ROWTYPE;
    v_id BIGINT;
BEGIN
    IF v_type NOT IN ('POST', 'REVIEW', 'COMMENT') OR v_ref_id IS NULL OR v_submit_by = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '审核提交参数不合法');
    END IF;
    SELECT * INTO v_existing FROM cbos.content_audit AS a
    WHERE a.tenant_id = p_tenant_id AND a.ref_type = v_type AND a.ref_id = v_ref_id;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_existing.id, 'status', v_existing.status, 'isIdempotent', true
        ));
    END IF;
    INSERT INTO cbos.content_audit (tenant_id, ref_type, ref_id, status, submit_by, reason)
    VALUES (p_tenant_id, v_type, v_ref_id, 0, v_submit_by,
            NULLIF(btrim(COALESCE(p_payload->>'reason', '')), ''))
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'status', 0, 'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.content_audit_decide(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_status SMALLINT := NULLIF(p_payload->>'status', '')::smallint;
    v_audit_by TEXT := LEFT(btrim(COALESCE(p_payload->>'auditBy', '')), 128);
    v_reason TEXT := NULLIF(btrim(COALESCE(p_payload->>'reason', '')), '');
    v_row cbos.content_audit%ROWTYPE;
    v_before JSONB;
    v_after JSONB;
BEGIN
    IF v_id IS NULL OR v_status NOT IN (1, 2) OR v_audit_by = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '审核决定参数不合法');
    END IF;
    SELECT * INTO v_row FROM cbos.content_audit AS a
    WHERE a.tenant_id = p_tenant_id AND a.id = v_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '审核单不存在');
    END IF;
    IF v_row.status <> 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '审核单当前状态不允许审核');
    END IF;
    IF v_row.submit_by = v_audit_by THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '提交人与审批人不得为同一账号');
    END IF;
    v_before := jsonb_build_object('status', v_row.status, 'reason', v_row.reason);
    v_after := jsonb_build_object('status', v_status, 'reason', v_reason, 'auditBy', v_audit_by);
    UPDATE cbos.content_audit AS a
       SET status = v_status, audit_by = v_audit_by, reason = COALESCE(v_reason, a.reason),
           audit_diff_json = jsonb_build_object('before', v_before, 'after', v_after), audited_at = NOW()
     WHERE a.id = v_id AND a.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'status', v_status));
END;
$$;

CREATE OR REPLACE FUNCTION public.content_audit_list(p_tenant_id bigint, p_query jsonb)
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
    IF v_status IS NOT NULL AND v_status NOT IN (0, 1, 2) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '审核状态不合法');
    END IF;
    WITH filtered AS (
        SELECT a.* FROM cbos.content_audit AS a
        WHERE a.tenant_id = p_tenant_id AND (v_status IS NULL OR a.status = v_status)
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', a.id, 'refType', a.ref_type, 'refId', a.ref_id, 'status', a.status,
                'submitBy', a.submit_by, 'auditBy', a.audit_by, 'reason', a.reason,
                'auditDiffJson', a.audit_diff_json,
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

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'sensitive_word_upsert(bigint, jsonb)',
        'sensitive_word_delete(bigint, bigint)',
        'sensitive_word_list(bigint)',
        'sensitive_word_check(bigint, text)',
        'content_audit_submit(bigint, jsonb)',
        'content_audit_decide(bigint, jsonb)',
        'content_audit_list(bigint, jsonb)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
