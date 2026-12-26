-- ============================================================================
-- 0019_inventory_query_recipe_rpc：库存查询、SKU 选项、配方管理与预估可售 RPC
-- 复用约定：云函数经 RdbService.rpc 调用；p_tenant_id 由服务端身份推导，禁止客户端传入。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role。
-- 约束：配方按新版本保存并停用旧版本（保留历史），仅成品可维护且物料不可重复；预估可售不锁定库存。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行；配方保存按成品 SKU 行锁串行化版本号。
-- ============================================================================

-- 库存列表：分页展示按店库存与 SKU 信息，支持关键词与低库存筛选；未传 storeId 用默认门店
CREATE OR REPLACE FUNCTION public.inventory_stock_list(p_tenant_id bigint, p_query jsonb)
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
    v_store bigint := COALESCE(NULLIF(p_query->>'storeId', '')::bigint, public._inventory_resolve_store_id(p_tenant_id, NULL));
    v_keyword text := btrim(COALESCE(p_query->>'keyword', ''));
    v_low boolean := lower(COALESCE(p_query->>'lowStock', 'false')) IN ('true', '1');
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT
            s.*, k.code AS sku_code, k.spec_name AS sku_name, k.item_type, k.unit, k.use_recipe,
            p.title AS spu_title
        FROM cbos.sku_store_stock AS s
        LEFT JOIN cbos.product_skus AS k ON k.tenant_id = s.tenant_id AND k.id = s.sku_id
        LEFT JOIN cbos.products AS p ON p.tenant_id = k.tenant_id AND p.id = k.spu_id
        WHERE s.tenant_id = p_tenant_id
          AND (v_store IS NULL OR s.store_id = v_store)
          AND (v_keyword = ''
               OR position(lower(v_keyword) IN lower(COALESCE(k.code, ''))) > 0
               OR position(lower(v_keyword) IN lower(k.spec_name)) > 0
               OR position(lower(v_keyword) IN lower(COALESCE(p.title, ''))) > 0)
          AND (NOT v_low OR (s.stock_warning_qty > 0 AND s.stock_qty <= s.stock_warning_qty))
    ), paged AS (
        SELECT * FROM filtered ORDER BY updated_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'storeId', s.store_id, 'skuId', s.sku_id, 'skuCode', s.sku_code,
            'skuName', s.sku_name, 'spuTitle', s.spu_title, 'itemType', COALESCE(s.item_type, 'PRODUCT'),
            'unit', COALESCE(s.unit, ''), 'useRecipe', COALESCE(s.use_recipe, FALSE),
            'stockQty', s.stock_qty, 'version', s.version, 'unitCostCents', s.unit_cost_cents,
            'stockWarningQty', s.stock_warning_qty,
            'isLowStock', (s.stock_warning_qty > 0 AND s.stock_qty <= s.stock_warning_qty),
            'updatedAt', to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY s.updated_at DESC, s.id DESC) FROM paged AS s), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

-- SKU 选项：供入库与配方编辑选择，按 itemType（PRODUCT/MATERIAL）与关键词筛选，最多 200 条
CREATE OR REPLACE FUNCTION public.inventory_sku_options(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE(jsonb_agg(jsonb_build_object(
        'id', k.id, 'code', k.code, 'specName', k.spec_name, 'spuTitle', COALESCE(p.title, ''),
        'itemType', k.item_type, 'useRecipe', k.use_recipe, 'unit', k.unit
    ) ORDER BY k.id), '[]'::jsonb))
    FROM (
        SELECT k0.* FROM cbos.product_skus AS k0
        LEFT JOIN cbos.products AS p0 ON p0.tenant_id = k0.tenant_id AND p0.id = k0.spu_id
        WHERE k0.tenant_id = p_tenant_id
          AND (NULLIF(p_query->>'itemType', '') IS NULL OR k0.item_type = (p_query->>'itemType'))
          AND (
              btrim(COALESCE(p_query->>'keyword', '')) = ''
              OR position(lower(btrim(p_query->>'keyword')) IN lower(COALESCE(k0.code, ''))) > 0
              OR position(lower(btrim(p_query->>'keyword')) IN lower(k0.spec_name)) > 0
              OR position(lower(btrim(p_query->>'keyword')) IN lower(COALESCE(p0.title, ''))) > 0
          )
        ORDER BY k0.id
        LIMIT 200
    ) AS k
    LEFT JOIN cbos.products AS p ON p.tenant_id = k.tenant_id AND p.id = k.spu_id
$$;

-- 配方读取：返回成品当前生效版本（status=1 的最大 version）及其物料行，无配方返回 NULL
CREATE OR REPLACE FUNCTION public.recipe_get(p_tenant_id bigint, p_product_sku_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_version integer;
BEGIN
    IF p_product_sku_id IS NULL THEN
        RETURN NULL;
    END IF;
    SELECT MAX(r.version) INTO v_version
    FROM cbos.recipe AS r
    WHERE r.tenant_id = p_tenant_id AND r.product_sku_id = p_product_sku_id AND r.status = 1;
    IF v_version IS NULL THEN
        RETURN NULL;
    END IF;
    RETURN jsonb_build_object(
        'productSkuId', p_product_sku_id,
        'version', v_version,
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', r.id, 'materialSkuId', r.material_sku_id,
                'materialSkuCode', s.code, 'materialSkuName', COALESCE(s.spec_name, ''),
                'unit', r.unit, 'quantity', r.quantity
            ) ORDER BY r.id)
            FROM cbos.recipe AS r
            LEFT JOIN cbos.product_skus AS s ON s.tenant_id = r.tenant_id AND s.id = r.material_sku_id
            WHERE r.tenant_id = p_tenant_id AND r.product_sku_id = p_product_sku_id AND r.version = v_version
        ), '[]'::jsonb)
    );
END;
$$;


-- 配方保存：校验成品/物料归属与重复后生成新版本并停用旧版本，同时置 product_skus.use_recipe=TRUE
CREATE OR REPLACE FUNCTION public.recipe_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_product_sku_id bigint;
    v_items jsonb := v_payload->'items';
    v_item jsonb;
    v_material_id bigint;
    v_quantity bigint;
    v_unit text;
    v_seen bigint[] := ARRAY[]::bigint[];
    v_version integer;
    v_count integer := 0;
BEGIN
    IF COALESCE(v_payload->>'productSkuId', '') !~ '^[0-9]+$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PRODUCT', 'message', '成品 SKU 不合法');
    END IF;
    v_product_sku_id := (v_payload->>'productSkuId')::bigint;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.product_skus AS s
        WHERE s.tenant_id = p_tenant_id AND s.id = v_product_sku_id AND s.item_type = 'PRODUCT'
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PRODUCT', 'message', '成品 SKU 不存在或非成品');
    END IF;
    IF v_items IS NULL OR jsonb_typeof(v_items) <> 'array'
       OR jsonb_array_length(v_items) = 0 OR jsonb_array_length(v_items) > 50 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ITEMS', 'message', '配方至少包含一项物料且不超过 50 项');
    END IF;
    FOR v_item IN SELECT value FROM jsonb_array_elements(v_items) LOOP
        IF NOT (v_item ? 'materialSkuId') OR NOT (v_item ? 'quantity')
           OR COALESCE(v_item->>'materialSkuId', '') !~ '^[0-9]+$'
           OR COALESCE(v_item->>'quantity', '') !~ '^[0-9]+$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ITEMS', 'message', '配方物料或数量不合法');
        END IF;
        v_material_id := (v_item->>'materialSkuId')::bigint;
        v_quantity := (v_item->>'quantity')::bigint;
        IF v_material_id <= 0 OR v_material_id = v_product_sku_id OR v_quantity <= 0 OR v_quantity > 1000000000 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_QUANTITY', 'message', '配方用量或物料不合法');
        END IF;
        IF v_material_id = ANY(v_seen) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'DUPLICATE_MATERIAL', 'message', '配方物料不可重复');
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM cbos.product_skus AS s
            WHERE s.tenant_id = p_tenant_id AND s.id = v_material_id AND s.item_type = 'MATERIAL'
        ) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_MATERIAL', 'message', '物料 SKU 不存在或非物料');
        END IF;
        v_seen := array_append(v_seen, v_material_id);
    END LOOP;
    PERFORM 1 FROM cbos.product_skus AS s
    WHERE s.tenant_id = p_tenant_id AND s.id = v_product_sku_id FOR UPDATE;
    SELECT COALESCE(MAX(r.version), 0) INTO v_version
    FROM cbos.recipe AS r WHERE r.tenant_id = p_tenant_id AND r.product_sku_id = v_product_sku_id;
    v_version := v_version + 1;
    UPDATE cbos.recipe AS r SET status = 0, updated_at = NOW()
    WHERE r.tenant_id = p_tenant_id AND r.product_sku_id = v_product_sku_id AND r.status = 1;
    FOR v_item IN SELECT value FROM jsonb_array_elements(v_items) LOOP
        v_material_id := (v_item->>'materialSkuId')::bigint;
        v_quantity := (v_item->>'quantity')::bigint;
        SELECT COALESCE(s.unit, '') INTO v_unit FROM cbos.product_skus AS s
        WHERE s.tenant_id = p_tenant_id AND s.id = v_material_id;
        v_unit := COALESCE(LEFT(NULLIF(btrim(COALESCE(v_item->>'unit', '')), ''), 16), v_unit);
        INSERT INTO cbos.recipe (tenant_id, product_sku_id, material_sku_id, quantity, unit, version, status)
        VALUES (p_tenant_id, v_product_sku_id, v_material_id, v_quantity, v_unit, v_version, 1);
        v_count := v_count + 1;
    END LOOP;
    UPDATE cbos.product_skus AS s SET use_recipe = TRUE, updated_at = NOW()
    WHERE s.tenant_id = p_tenant_id AND s.id = v_product_sku_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'productSkuId', v_product_sku_id, 'version', v_version, 'itemCount', v_count
    ));
END;
$$;

-- 配方停用：停用当前生效版本并置 product_skus.use_recipe=FALSE（保留历史版本）
CREATE OR REPLACE FUNCTION public.recipe_delete(p_tenant_id bigint, p_product_sku_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_version integer;
    v_cleared integer := 0;
BEGIN
    IF p_product_sku_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM cbos.product_skus AS s WHERE s.tenant_id = p_tenant_id AND s.id = p_product_sku_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SKU_NOT_FOUND', 'message', 'SKU 不存在');
    END IF;
    PERFORM 1 FROM cbos.product_skus AS s
    WHERE s.tenant_id = p_tenant_id AND s.id = p_product_sku_id FOR UPDATE;
    SELECT MAX(r.version) INTO v_version FROM cbos.recipe AS r
    WHERE r.tenant_id = p_tenant_id AND r.product_sku_id = p_product_sku_id AND r.status = 1;
    UPDATE cbos.recipe AS r SET status = 0, updated_at = NOW()
    WHERE r.tenant_id = p_tenant_id AND r.product_sku_id = p_product_sku_id AND r.status = 1;
    GET DIAGNOSTICS v_cleared = ROW_COUNT;
    UPDATE cbos.product_skus AS s SET use_recipe = FALSE, updated_at = NOW()
    WHERE s.tenant_id = p_tenant_id AND s.id = p_product_sku_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'productSkuId', p_product_sku_id,
        'cleared', v_cleared > 0,
        'disabledVersion', CASE WHEN v_cleared > 0 THEN v_version ELSE NULL END
    ));
END;
$$;

-- 预估可售：无配方按自身 SKU 库存；有配方按各物料 floor(库存/用量) 最小值，不锁定库存
CREATE OR REPLACE FUNCTION public.inventory_stock_estimate(p_tenant_id bigint, p_store_id bigint, p_product_sku_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_store bigint := public._inventory_resolve_store_id(p_tenant_id, p_store_id);
    v_sku cbos.product_skus%ROWTYPE;
    v_version integer;
    v_capacity integer;
    v_materials integer;
BEGIN
    IF v_store IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'STORE_NOT_FOUND', 'message', '门店不存在或未启用');
    END IF;
    SELECT * INTO v_sku FROM cbos.product_skus AS s
    WHERE s.tenant_id = p_tenant_id AND s.id = p_product_sku_id;
    IF NOT FOUND OR v_sku.item_type <> 'PRODUCT' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PRODUCT', 'message', '成品 SKU 不存在或非成品');
    END IF;
    IF NOT v_sku.use_recipe THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'productSkuId', p_product_sku_id, 'storeId', v_store, 'mode', 'SELF',
            'estimatedCapacity', COALESCE((
                SELECT s.stock_qty FROM cbos.sku_store_stock AS s
                WHERE s.tenant_id = p_tenant_id AND s.store_id = v_store AND s.sku_id = p_product_sku_id
            ), 0),
            'recipeVersion', NULL, 'materialCount', 0
        ));
    END IF;
    SELECT MAX(r.version) INTO v_version FROM cbos.recipe AS r
    WHERE r.tenant_id = p_tenant_id AND r.product_sku_id = p_product_sku_id AND r.status = 1;
    IF v_version IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'RECIPE_MISSING', 'message', '成品未维护配方');
    END IF;
    SELECT MIN((COALESCE(s.stock_qty, 0) / r.quantity)::integer), COUNT(*)::integer
      INTO v_capacity, v_materials
    FROM cbos.recipe AS r
    LEFT JOIN cbos.sku_store_stock AS s
      ON s.tenant_id = r.tenant_id AND s.store_id = v_store AND s.sku_id = r.material_sku_id
    WHERE r.tenant_id = p_tenant_id AND r.product_sku_id = p_product_sku_id AND r.version = v_version;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'productSkuId', p_product_sku_id, 'storeId', v_store, 'mode', 'RECIPE',
        'estimatedCapacity', COALESCE(v_capacity, 0),
        'recipeVersion', v_version, 'materialCount', COALESCE(v_materials, 0)
    ));
END;
$$;

-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
REVOKE ALL ON FUNCTION public.inventory_stock_list (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.inventory_sku_options (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.recipe_get (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.recipe_upsert (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.recipe_delete (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.inventory_stock_estimate (bigint, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.inventory_stock_list (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_sku_options (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.recipe_get (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.recipe_upsert (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.recipe_delete (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_stock_estimate (bigint, bigint, bigint) TO service_role;
