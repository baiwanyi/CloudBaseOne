-- ============================================================================
-- 0026_agent_rpc（增量迁移）：代理商体系域 RPC（商品范围）
--
-- 说明：代理商商品范围与佣金比例配置；后续代理商主体、等级与结算 RPC 在此文件追加。
-- 幂等与安全：全部 IF NOT EXISTS；RLS 策略以 DROP POLICY IF EXISTS 后重建。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.agent_scope_list(p_tenant_id bigint, p_agent_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', s.id,
        'agentId', s.agent_id,
        'type', s.type,
        'refId', s.ref_id,
        'refCode', s.ref_code,
        'commissionRate', s.commission_rate::text,
        'createdAt', to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY s.type, s.id), '[]'::jsonb)
    FROM cbos.agent_product_scopes AS s
    WHERE s.tenant_id = p_tenant_id
      AND (p_agent_id IS NULL OR s.agent_id = p_agent_id)
$$;

CREATE OR REPLACE FUNCTION public.agent_scope_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_agent_id BIGINT := COALESCE(NULLIF(p_payload->>'agentId', '')::bigint, 0);
    v_type INTEGER := COALESCE(NULLIF(p_payload->>'type', '')::integer, 0);
    v_ref_id BIGINT := NULLIF(p_payload->>'refId', '')::bigint;
    v_ref_code TEXT := NULLIF(btrim(COALESCE(p_payload->>'refCode', '')), '');
    v_rate NUMERIC(5, 4) := COALESCE(NULLIF(p_payload->>'commissionRate', '')::numeric, 0);
    v_new_id BIGINT;
BEGIN
    IF v_agent_id <= 0 OR v_type NOT IN (1, 2, 3) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '代理商或范围类型不合法');
    END IF;
    IF v_rate < 0 OR v_rate > 1 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '佣金比例必须在 0 与 1 之间');
    END IF;
    IF v_type = 1 AND NOT EXISTS (
        SELECT 1 FROM cbos.product_categories AS c WHERE c.tenant_id = p_tenant_id AND c.id = v_ref_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '分类不存在');
    END IF;
    IF v_type = 2 AND NOT EXISTS (
        SELECT 1 FROM cbos.product_brands AS b WHERE b.tenant_id = p_tenant_id AND b.id = v_ref_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '品牌不存在');
    END IF;
    IF v_type = 3 AND (v_ref_code IS NULL OR NOT EXISTS (
        SELECT 1 FROM cbos.products AS p
        WHERE p.tenant_id = p_tenant_id AND p.code = v_ref_code
    )) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品编码不存在');
    END IF;
    IF v_id > 0 THEN
        PERFORM 1 FROM cbos.agent_product_scopes AS s
        WHERE s.id = v_id AND s.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '代理商商品范围不存在');
        END IF;
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.agent_product_scopes AS s
        WHERE s.tenant_id = p_tenant_id AND s.agent_id = v_agent_id AND s.type = v_type
          AND s.id <> v_id
          AND (
              (v_type = 3 AND s.ref_code = v_ref_code)
              OR (v_type <> 3 AND s.ref_id = v_ref_id)
          )
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '该代理商已配置此商品范围');
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.agent_product_scopes AS s
        SET type = v_type, ref_id = v_ref_id, ref_code = v_ref_code,
            commission_rate = v_rate, updated_at = NOW()
        WHERE s.id = v_id AND s.tenant_id = p_tenant_id;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.agent_product_scopes
            (tenant_id, agent_id, type, ref_id, ref_code, commission_rate)
        VALUES (p_tenant_id, v_agent_id, v_type, v_ref_id, v_ref_code, v_rate)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_scope_delete(p_tenant_id bigint, p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    DELETE FROM cbos.agent_product_scopes AS s WHERE s.id = p_id AND s.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '代理商商品范围不存在');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_id));
END;
$$;


-- ----------------------------------------------------------------------------
-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.agent_scope_list (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.agent_scope_upsert (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.agent_scope_delete (bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.agent_scope_list (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_scope_upsert (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_scope_delete (bigint, bigint) TO service_role;
