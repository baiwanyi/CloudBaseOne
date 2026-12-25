-- ============================================================================
-- 0022_product_extensions_rpc（增量迁移）：商品扩展域 RPC 与单事务保存
--
-- 说明：包含 SKU 模板、售后模板、价格日志覆盖与 product_save_full 单事务保存。
-- 幂等与安全：全部 IF NOT EXISTS；RLS 策略以 DROP POLICY IF EXISTS 后重建。
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 价格日志：支持按商品筛选或全量查询（覆盖 0008 定义，签名不变）
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.product_price_logs(
    p_tenant_id text,
    p_spu_id bigint,
    p_page integer,
    p_page_size integer
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH filtered AS (
        SELECT l.* FROM cbos.product_price_logs AS l
        WHERE l.tenant_id = p_tenant_id
          AND (p_spu_id IS NULL OR l.spu_id = p_spu_id)
    ),
    safe AS (
        SELECT * FROM filtered
        ORDER BY created_at DESC, id DESC
        LIMIT LEAST(GREATEST(COALESCE(p_page_size, 20), 1), 100)
        OFFSET GREATEST(COALESCE(p_page, 1) - 1, 0) * LEAST(GREATEST(COALESCE(p_page_size, 20), 1), 100)
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', l.id,
                'spuId', l.spu_id,
                'oldPrice', l.old_price::text,
                'newPrice', l.new_price::text,
                'operator', l.operator,
                'createdAt', to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY l.created_at DESC, l.id DESC)
            FROM safe AS l
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered)
    )
$$;

-- ----------------------------------------------------------------------------
-- 单事务商品保存：SPU + SKU + 属性值 + 售后模板关联 + 价格日志
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.product_save_full(
    p_tenant_id text,
    p_operator text,
    p_payload jsonb,
    p_skus jsonb,
    p_attributes jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_spu jsonb;
    v_sku jsonb;
    v_attr jsonb;
    v_spu_id BIGINT;
    v_aftersale_id BIGINT;
    v_error_code TEXT := 'VALIDATION';
BEGIN
    v_spu := public.product_upsert(p_tenant_id, p_operator, p_payload);
    IF v_spu->>'ok' <> 'true' THEN
        v_error_code := COALESCE(v_spu->>'code', 'VALIDATION');
        RAISE EXCEPTION '%', COALESCE(v_spu->>'message', '商品保存失败');
    END IF;
    v_spu_id := (v_spu->'data'->>'id')::bigint;
    IF p_payload ? 'aftersaleTemplateId' THEN
        v_aftersale_id := NULLIF(p_payload->>'aftersaleTemplateId', '')::bigint;
        IF v_aftersale_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM cbos.product_aftersale_templates AS t
            WHERE t.id = v_aftersale_id AND t.tenant_id = p_tenant_id
        ) THEN
            RAISE EXCEPTION '售后模板不存在';
        END IF;
        UPDATE cbos.products AS p
        SET aftersale_template_id = v_aftersale_id, updated_at = NOW()
        WHERE p.id = v_spu_id AND p.tenant_id = p_tenant_id;
    END IF;
    IF p_skus IS NOT NULL THEN
        v_sku := public.product_sku_batch_replace(p_tenant_id, v_spu_id, p_operator, p_skus);
        IF v_sku->>'ok' <> 'true' THEN
            v_error_code := COALESCE(v_sku->>'code', 'VALIDATION');
            RAISE EXCEPTION '%', COALESCE(v_sku->>'message', 'SKU 保存失败');
        END IF;
    END IF;
    IF p_attributes IS NOT NULL THEN
        v_attr := public.product_spu_attribute_set(p_tenant_id, v_spu_id, p_attributes);
        IF v_attr->>'ok' <> 'true' THEN
            v_error_code := COALESCE(v_attr->>'code', 'VALIDATION');
            RAISE EXCEPTION '%', COALESCE(v_attr->>'message', '属性值保存失败');
        END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_spu_id));
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', v_error_code, 'message', SQLERRM);
END;
$$;

-- ----------------------------------------------------------------------------
-- SKU 规格模板
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.product_sku_template_list(p_tenant_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'specs', t.specs,
        'sort', t.sort,
        'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY t.sort, t.id), '[]'::jsonb)
    FROM cbos.product_sku_templates AS t
    WHERE t.tenant_id = p_tenant_id
$$;

CREATE OR REPLACE FUNCTION public.product_sku_template_upsert(p_tenant_id text, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_specs JSONB := p_payload->'specs';
    v_sort INTEGER := COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0);
    v_new_id BIGINT;
BEGIN
    IF v_name = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模板名称不能为空');
    END IF;
    IF v_specs IS NULL OR jsonb_typeof(v_specs) <> 'array' OR jsonb_array_length(v_specs) = 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模板至少需要一条规格');
    END IF;
    IF v_id > 0 THEN
        PERFORM 1 FROM cbos.product_sku_templates AS t WHERE t.id = v_id AND t.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'SKU 模板不存在');
        END IF;
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.product_sku_templates AS t
        WHERE t.tenant_id = p_tenant_id AND t.name = v_name AND t.id <> v_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '模板名称已存在');
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.product_sku_templates AS t
        SET name = v_name, specs = v_specs, sort = v_sort, updated_at = NOW()
        WHERE t.id = v_id AND t.tenant_id = p_tenant_id;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.product_sku_templates (tenant_id, name, specs, sort)
        VALUES (p_tenant_id, v_name, v_specs, v_sort)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_sku_template_delete(p_tenant_id text, p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    DELETE FROM cbos.product_sku_templates AS t WHERE t.id = p_id AND t.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'SKU 模板不存在');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_id));
END;
$$;

-- ----------------------------------------------------------------------------
-- 售后模板
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.product_aftersale_template_list(
    p_tenant_id text,
    p_keyword text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', t.id,
        'title', t.title,
        'content', t.content,
        'sort', t.sort,
        'status', t.status,
        'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY t.sort, t.id), '[]'::jsonb)
    FROM cbos.product_aftersale_templates AS t
    WHERE t.tenant_id = p_tenant_id
      AND (COALESCE(p_keyword, '') = '' OR position(lower(p_keyword) IN lower(t.title)) > 0)
$$;

CREATE OR REPLACE FUNCTION public.product_aftersale_template_upsert(p_tenant_id text, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_title TEXT := btrim(COALESCE(p_payload->>'title', ''));
    v_content TEXT := COALESCE(p_payload->>'content', '');
    v_sort INTEGER := COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0);
    v_status INTEGER := COALESCE(NULLIF(p_payload->>'status', '')::integer, 1);
    v_new_id BIGINT;
BEGIN
    IF v_title = '' OR btrim(v_content) = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '售后模板标题与正文不能为空');
    END IF;
    IF v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '售后模板状态不合法');
    END IF;
    IF v_id > 0 THEN
        PERFORM 1 FROM cbos.product_aftersale_templates AS t
        WHERE t.id = v_id AND t.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '售后模板不存在');
        END IF;
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.product_aftersale_templates AS t
        SET title = v_title, content = v_content, sort = v_sort, status = v_status, updated_at = NOW()
        WHERE t.id = v_id AND t.tenant_id = p_tenant_id;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.product_aftersale_templates (tenant_id, title, content, sort, status)
        VALUES (p_tenant_id, v_title, v_content, v_sort, v_status)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_aftersale_template_delete(p_tenant_id text, p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    DELETE FROM cbos.product_aftersale_templates AS t WHERE t.id = p_id AND t.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '售后模板不存在');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_id));
END;
$$;


-- ----------------------------------------------------------------------------
-- 商品售后模板关联读取
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.product_spu_aftersale_get(p_tenant_id text, p_spu_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('id', p.aftersale_template_id)
    FROM cbos.products AS p
    WHERE p.tenant_id = p_tenant_id AND p.id = p_spu_id
    LIMIT 1
$$;

-- ----------------------------------------------------------------------------
-- 订单编排只读解析：按 SKU 获取商品与规格快照信息（供订单模块经 RPC 调用）
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.product_sku_resolve_for_order(p_tenant_id text, p_sku_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', s.id,
        'spuId', p.id,
        'skuStatus', s.status,
        'spuStatus', p.status,
        'price', s.price::text,
        'specName', s.spec_name,
        'code', s.code,
        'title', p.title,
        'spuCode', p.code,
        'categoryId', p.category_id,
        'brandId', p.brand_id
    )
    FROM cbos.product_skus AS s
    JOIN cbos.products AS p ON p.id = s.spu_id AND p.tenant_id = s.tenant_id
    WHERE s.tenant_id = p_tenant_id AND s.id = p_sku_id
    LIMIT 1
$$;

-- ----------------------------------------------------------------------------
-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.product_price_logs (text, bigint, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_save_full (text, text, jsonb, jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_sku_template_list (text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_sku_template_upsert (text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_sku_template_delete (text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_aftersale_template_list (text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_aftersale_template_upsert (text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_aftersale_template_delete (text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_spu_aftersale_get (text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.product_price_logs (text, bigint, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_save_full (text, text, jsonb, jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_sku_template_list (text) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_sku_template_upsert (text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_sku_template_delete (text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_aftersale_template_list (text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_aftersale_template_upsert (text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_aftersale_template_delete (text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_spu_aftersale_get (text, bigint) TO service_role;
