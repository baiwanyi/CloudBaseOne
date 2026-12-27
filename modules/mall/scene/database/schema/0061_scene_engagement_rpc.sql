-- ============================================================================
-- 0061_scene_engagement_rpc：场景访问统计、小程序码与商户档案 RPC
-- 约定：访问只记录脱敏 visitor_key，scene_code 必须已注册且启用；每日统计按 UTC 日期幂等累计。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.scene_visit_log_add(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_code TEXT := NULLIF(btrim(COALESCE(p_payload->>'sceneCode', '')), '');
    v_visitor TEXT := NULLIF(btrim(COALESCE(p_payload->>'visitorKey', '')), '');
    v_store_id BIGINT := NULLIF(p_payload->>'storeId', '')::bigint;
    v_date DATE := (NOW() AT TIME ZONE 'UTC')::date;
BEGIN
    IF v_code IS NULL OR v_code !~ '^[A-Za-z0-9_-]{4,32}$'
       OR v_visitor IS NULL OR v_visitor !~ '^[A-Za-z0-9_-]{8,64}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '场景访问参数不合法');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.scene_code AS c
        WHERE c.code = v_code AND c.status = 1 AND (c.expires_at IS NULL OR c.expires_at > NOW())
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SCENE_INVALID', 'message', '场景码无效或已停用');
    END IF;
    INSERT INTO cbos.scene_visit_log (tenant_id, scene_code, visitor_key, store_id)
    VALUES (p_tenant_id, v_code, v_visitor, v_store_id);
    INSERT INTO cbos.scene_daily_stats (tenant_id, stat_date, scene_code, visit_count)
    VALUES (p_tenant_id, v_date, v_code, 1)
    ON CONFLICT (tenant_id, stat_date, scene_code) DO UPDATE
        SET visit_count = cbos.scene_daily_stats.visit_count + 1, updated_at = NOW();
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('sceneCode', v_code, 'statDate', to_char(v_date, 'YYYY-MM-DD')));
END;
$$;

CREATE OR REPLACE FUNCTION public.scene_daily_stats_list(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'statDate', to_char(s.stat_date, 'YYYY-MM-DD'), 'sceneCode', s.scene_code,
            'visitCount', s.visit_count, 'orderCount', s.order_count, 'amountCents', s.amount_cents
        ) ORDER BY s.stat_date DESC, s.scene_code ASC)
        FROM (
            SELECT * FROM cbos.scene_daily_stats
            WHERE tenant_id = p_tenant_id
            ORDER BY stat_date DESC, scene_code ASC LIMIT LEAST(GREATEST(COALESCE(p_limit, 30), 1), 100)
        ) AS s
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.mini_program_code_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_code TEXT := NULLIF(btrim(COALESCE(p_payload->>'sceneCode', '')), '');
    v_type TEXT := NULLIF(btrim(COALESCE(p_payload->>'codeType', '')), '');
    v_biz_id BIGINT := NULLIF(p_payload->>'bizId', '')::bigint;
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
BEGIN
    IF v_code IS NULL OR v_code !~ '^[A-Za-z0-9_-]{4,32}$'
       OR v_type NOT IN ('MERCHANT_HOME', 'CUSTOMER_QUOTE', 'AGENT_SCENE', 'COLLECTION', 'MALL')
       OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '小程序码参数不合法');
    END IF;
    INSERT INTO cbos.mini_program_code (tenant_id, scene_code, code_type, biz_id, status)
    VALUES (p_tenant_id, v_code, v_type, v_biz_id, v_status)
    ON CONFLICT (tenant_id, scene_code) DO UPDATE
        SET code_type = EXCLUDED.code_type, biz_id = EXCLUDED.biz_id,
            status = EXCLUDED.status, updated_at = NOW();
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('sceneCode', v_code, 'codeType', v_type));
END;
$$;

CREATE OR REPLACE FUNCTION public.mini_program_code_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', c.id, 'sceneCode', c.scene_code, 'codeType', c.code_type,
            'bizId', c.biz_id, 'status', c.status
        ) ORDER BY c.id DESC)
        FROM cbos.mini_program_code AS c WHERE c.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.merchant_profile_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_store_id BIGINT := NULLIF(p_payload->>'storeId', '')::bigint;
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
BEGIN
    IF v_store_id IS NULL OR v_store_id <= 0 OR v_name = '' OR char_length(v_name) > 128 OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商户档案参数不合法');
    END IF;
    INSERT INTO cbos.merchant_profile (tenant_id, store_id, name, intro, logo, phone, address, status)
    VALUES (p_tenant_id, v_store_id, v_name,
            btrim(COALESCE(p_payload->>'intro', '')),
            NULLIF(btrim(COALESCE(p_payload->>'logo', '')), ''),
            NULLIF(btrim(COALESCE(p_payload->>'phone', '')), ''),
            NULLIF(btrim(COALESCE(p_payload->>'address', '')), ''),
            v_status)
    ON CONFLICT (tenant_id, store_id) DO UPDATE
        SET name = EXCLUDED.name, intro = EXCLUDED.intro, logo = EXCLUDED.logo,
            phone = EXCLUDED.phone, address = EXCLUDED.address,
            status = EXCLUDED.status, updated_at = NOW();
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('storeId', v_store_id, 'name', v_name));
END;
$$;

CREATE OR REPLACE FUNCTION public.merchant_profile_get(p_tenant_id bigint, p_store_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'storeId', m.store_id, 'name', m.name, 'intro', m.intro, 'logo', m.logo,
        'phone', m.phone, 'address', m.address, 'status', m.status
    )
    FROM cbos.merchant_profile AS m
    WHERE m.tenant_id = p_tenant_id AND m.store_id = p_store_id AND m.status = 1 LIMIT 1
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'scene_visit_log_add(bigint, jsonb)',
        'scene_daily_stats_list(bigint, integer)',
        'mini_program_code_upsert(bigint, jsonb)',
        'mini_program_code_list(bigint)',
        'merchant_profile_upsert(bigint, jsonb)',
        'merchant_profile_get(bigint, bigint)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
