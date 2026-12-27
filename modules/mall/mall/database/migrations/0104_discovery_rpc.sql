-- ============================================================================
-- 0053_discovery_rpc：搜索热词、收藏与浏览历史 RPC
-- 约定：搜索词只入热词聚合表，不关联顾客；收藏与浏览历史按 customer_id 强归属并校验租户。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- 幂等：搜索按 (tenant_id, keyword) 累加热度；收藏切换与浏览历史按唯一键幂等。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.search_log(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_keyword TEXT := btrim(COALESCE(p_payload->>'keyword', ''));
    v_heat BIGINT;
BEGIN
    IF v_keyword = '' OR char_length(v_keyword) > 64 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '搜索词不合法');
    END IF;
    INSERT INTO cbos.search_hot_word (tenant_id, keyword, heat)
    VALUES (p_tenant_id, v_keyword, 1)
    ON CONFLICT (tenant_id, keyword) DO UPDATE
        SET heat = cbos.search_hot_word.heat + 1, updated_at = NOW()
    RETURNING heat INTO v_heat;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('keyword', v_keyword, 'heat', v_heat));
END;
$$;

CREATE OR REPLACE FUNCTION public.hot_word_list(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('keyword', w.keyword, 'heat', w.heat) ORDER BY w.heat DESC, w.id ASC)
        FROM (
            SELECT keyword, heat, id FROM cbos.search_hot_word
            WHERE tenant_id = p_tenant_id AND status = 1
            ORDER BY heat DESC, id ASC LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50)
        ) AS w
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.favorite_toggle(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_customer_id BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_ref_type TEXT := NULLIF(btrim(COALESCE(p_payload->>'refType', '')), '');
    v_ref_id BIGINT := NULLIF(p_payload->>'refId', '')::bigint;
    v_deleted BOOLEAN := FALSE;
BEGIN
    IF v_customer_id IS NULL OR v_ref_id IS NULL OR v_ref_type NOT IN ('SPU', 'POST', 'SCENE') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '收藏参数不合法');
    END IF;
    PERFORM 1 FROM cbos.customer AS c WHERE c.id = v_customer_id AND c.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND', 'message', '顾客不存在');
    END IF;
    DELETE FROM cbos.customer_favorite AS f
    WHERE f.tenant_id = p_tenant_id AND f.customer_id = v_customer_id
      AND f.ref_type = v_ref_type AND f.ref_id = v_ref_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    IF v_deleted THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('favorited', false, 'refType', v_ref_type, 'refId', v_ref_id));
    END IF;
    INSERT INTO cbos.customer_favorite (tenant_id, customer_id, ref_type, ref_id)
    VALUES (p_tenant_id, v_customer_id, v_ref_type, v_ref_id)
    ON CONFLICT (tenant_id, customer_id, ref_type, ref_id) DO NOTHING;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('favorited', true, 'refType', v_ref_type, 'refId', v_ref_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.favorite_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_customer_id BIGINT := NULLIF(v_query->>'customerId', '')::bigint;
    v_ref_type TEXT := NULLIF(btrim(COALESCE(v_query->>'refType', '')), '');
    v_page INTEGER := GREATEST(COALESCE(NULLIF(v_query->>'page', '')::integer, 1), 1);
    v_page_size INTEGER := LEAST(GREATEST(COALESCE(NULLIF(v_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_result jsonb;
BEGIN
    IF v_customer_id IS NULL OR v_customer_id <= 0
       OR (v_ref_type IS NOT NULL AND v_ref_type NOT IN ('SPU', 'POST', 'SCENE')) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '查询参数不合法');
    END IF;
    WITH filtered AS (
        SELECT f.* FROM cbos.customer_favorite AS f
        WHERE f.tenant_id = p_tenant_id AND f.customer_id = v_customer_id
          AND (v_ref_type IS NULL OR f.ref_type = v_ref_type)
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', f.id, 'refType', f.ref_type, 'refId', f.ref_id,
                'createdAt', to_char(f.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY f.created_at DESC, f.id DESC)
            FROM (SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset) AS f
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.view_history_add(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_customer_id BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_ref_type TEXT := NULLIF(btrim(COALESCE(p_payload->>'refType', '')), '');
    v_ref_id BIGINT := NULLIF(p_payload->>'refId', '')::bigint;
BEGIN
    IF v_customer_id IS NULL OR v_ref_id IS NULL OR v_ref_type NOT IN ('SPU', 'POST', 'SCENE') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '浏览记录参数不合法');
    END IF;
    PERFORM 1 FROM cbos.customer AS c WHERE c.id = v_customer_id AND c.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND', 'message', '顾客不存在');
    END IF;
    INSERT INTO cbos.customer_view_history (tenant_id, customer_id, ref_type, ref_id, viewed_at)
    VALUES (p_tenant_id, v_customer_id, v_ref_type, v_ref_id, NOW())
    ON CONFLICT (tenant_id, customer_id, ref_type, ref_id) DO UPDATE SET viewed_at = NOW();
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('refType', v_ref_type, 'refId', v_ref_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.view_history_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_customer_id BIGINT := NULLIF(v_query->>'customerId', '')::bigint;
    v_limit INTEGER := LEAST(GREATEST(COALESCE(NULLIF(v_query->>'limit', '')::integer, 20), 1), 100);
BEGIN
    IF v_customer_id IS NULL OR v_customer_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '顾客标识不合法');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', h.id, 'refType', h.ref_type, 'refId', h.ref_id,
            'viewedAt', to_char(h.viewed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY h.viewed_at DESC, h.id DESC)
        FROM (SELECT * FROM cbos.customer_view_history
              WHERE tenant_id = p_tenant_id AND customer_id = v_customer_id
              ORDER BY viewed_at DESC, id DESC LIMIT v_limit) AS h
    ), '[]'::jsonb));
END;
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'search_log(bigint, jsonb)',
        'hot_word_list(bigint, integer)',
        'favorite_toggle(bigint, jsonb)',
        'favorite_list(bigint, jsonb)',
        'view_history_add(bigint, jsonb)',
        'view_history_list(bigint, jsonb)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
