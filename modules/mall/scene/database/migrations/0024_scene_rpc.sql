-- ============================================================================
-- 0024_scene_rpc（增量迁移）：场景值分销域 RPC（场景商品定价）
--
-- 说明：场景商品独立定价、推荐位与库存管理；后续场景主体与接龙收款 RPC 在此文件追加。
-- 幂等与安全：全部 IF NOT EXISTS；RLS 策略以 DROP POLICY IF EXISTS 后重建。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.scene_product_list(p_tenant_id bigint, p_scene_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', sp.id,
        'sceneId', sp.scene_id,
        'spuId', sp.spu_id,
        'spuTitle', p.title,
        'spuCode', p.code,
        'priceCents', sp.price_cents,
        'isRecommend', sp.is_recommend,
        'recommendSort', sp.recommend_sort,
        'stock', sp.stock,
        'soldCount', sp.sold_count,
        'createdAt', to_char(sp.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(sp.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY sp.recommend_sort, sp.id), '[]'::jsonb)
    FROM cbos.scene_products AS sp
    JOIN cbos.products AS p ON p.id = sp.spu_id AND p.tenant_id = sp.tenant_id
    WHERE sp.tenant_id = p_tenant_id
      AND (p_scene_id IS NULL OR sp.scene_id = p_scene_id)
$$;

CREATE OR REPLACE FUNCTION public.scene_product_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_scene_id BIGINT := COALESCE(NULLIF(p_payload->>'sceneId', '')::bigint, 0);
    v_spu_id BIGINT := COALESCE(NULLIF(p_payload->>'spuId', '')::bigint, 0);
    v_price BIGINT := COALESCE(NULLIF(p_payload->>'priceCents', '')::bigint, 0);
    v_recommend BOOLEAN := COALESCE(NULLIF(p_payload->>'isRecommend', '')::boolean, FALSE);
    v_recommend_sort INTEGER := COALESCE(NULLIF(p_payload->>'recommendSort', '')::integer, 0);
    v_stock INTEGER := GREATEST(COALESCE(NULLIF(p_payload->>'stock', '')::integer, 0), 0);
    v_new_id BIGINT;
BEGIN
    IF v_scene_id <= 0 OR v_spu_id <= 0 OR v_price < 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '场景、商品或场景价不合法');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM cbos.products AS p WHERE p.id = v_spu_id AND p.tenant_id = p_tenant_id) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品不存在');
    END IF;
    IF v_id > 0 THEN
        PERFORM 1 FROM cbos.scene_products AS sp
        WHERE sp.id = v_id AND sp.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '场景商品不存在');
        END IF;
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.scene_products AS sp
        WHERE sp.tenant_id = p_tenant_id AND sp.scene_id = v_scene_id
          AND sp.spu_id = v_spu_id AND sp.id <> v_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '该场景下已配置此商品');
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.scene_products AS sp
        SET scene_id = v_scene_id, spu_id = v_spu_id, price_cents = v_price,
            is_recommend = v_recommend, recommend_sort = v_recommend_sort,
            stock = v_stock, updated_at = NOW()
        WHERE sp.id = v_id AND sp.tenant_id = p_tenant_id;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.scene_products
            (tenant_id, scene_id, spu_id, price_cents, is_recommend, recommend_sort, stock)
        VALUES (p_tenant_id, v_scene_id, v_spu_id, v_price, v_recommend, v_recommend_sort, v_stock)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.scene_product_delete(p_tenant_id bigint, p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    DELETE FROM cbos.scene_products AS sp WHERE sp.id = p_id AND sp.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '场景商品不存在');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_id));
END;
$$;


-- ----------------------------------------------------------------------------
-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.scene_product_list (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.scene_product_upsert (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.scene_product_delete (bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.scene_product_list (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.scene_product_upsert (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.scene_product_delete (bigint, bigint) TO service_role;
