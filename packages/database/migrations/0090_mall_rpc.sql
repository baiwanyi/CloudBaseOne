-- ============================================================================
-- 0040_mall_rpc：商城 6.1 RPC（场景短码解析、公开商城首页/分类/详情、运费模板、顾客地址、配额计数）
-- 复用约定：公开商城接口经 mall_home/mall_category/mall_detail 返回白名单字段；scene_code_resolve 按短码跨租户解析。
-- 安全：SECURITY DEFINER + 固定 search_path；租户数据强制按 p_tenant_id 过滤；统一 ok 包装与 VALIDATION 错误；仅授 service_role。
-- 隐私：地址接口仅按 customer_id 归属返回本人地址；商城详情不返回 SPU/SKU 编码与成本；手机号不进入日志与公开接口。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.scene_code_resolve(p_code text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'code', c.code,
        'codeType', c.code_type,
        'tenantId', c.tenant_id,
        'storeId', c.store_id,
        'bizId', c.biz_id
    )
    FROM cbos.scene_code AS c
    WHERE c.code = btrim(COALESCE(p_code, ''))
      AND c.status = 1
      AND (c.expires_at IS NULL OR c.expires_at > NOW())
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.mall_home(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_channel text := NULLIF(btrim(COALESCE(v_query->>'channel', '')), '');
    v_search text := btrim(COALESCE(v_query->>'keyword', ''));
    v_limit_text text := btrim(COALESCE(v_query->>'limit', ''));
    v_limit integer;
    v_categories jsonb;
    v_items jsonb;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    IF v_channel IS NOT NULL AND v_channel NOT IN ('GENERAL', 'SEASONAL', 'CUSTOM', 'ALL') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商城频道不合法');
    END IF;
    IF v_channel = 'ALL' THEN
        v_channel := NULL;
    END IF;
    IF char_length(v_search) > 64 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '关键词过长');
    END IF;
    IF v_limit_text <> '' AND v_limit_text !~ '^[0-9]{1,3}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '条数限制不合法');
    END IF;
    v_limit := CASE WHEN v_limit_text = '' THEN 20 ELSE LEAST(GREATEST(v_limit_text::integer, 1), 50) END;
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', c.id, 'parentId', c.parent_id, 'name', c.name, 'image', c.image, 'sort', c.sort
    ) ORDER BY c.sort, c.id), '[]'::jsonb)
    INTO v_categories
    FROM cbos.product_categories AS c
    WHERE c.tenant_id = p_tenant_id AND c.status = 1;
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', p.id, 'title', p.title, 'summary', p.summary, 'cover', p.cover,
        'images', COALESCE(p.images, '[]'::jsonb),
        'suggestPriceCents', p.suggest_price_cents, 'mallChannel', p.mall_channel,
        'stock', COALESCE((
            SELECT SUM(st.stock_qty)::integer
            FROM cbos.product_skus AS s
            JOIN cbos.sku_store_stock AS st ON st.tenant_id = s.tenant_id AND st.sku_id = s.id
            WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1
        ), 0)
    ) ORDER BY p.sort ASC, p.id DESC), '[]'::jsonb)
    INTO v_items
    FROM (
        SELECT p.* FROM cbos.products AS p
        WHERE p.tenant_id = p_tenant_id AND p.status = 1 AND p.mall_visible
          AND (v_channel IS NULL OR p.mall_channel = v_channel)
          AND (v_search = ''
               OR position(lower(v_search) IN lower(p.title)) > 0
               OR position(lower(v_search) IN lower(COALESCE(p.summary, ''))) > 0)
        ORDER BY p.sort ASC, p.id DESC
        LIMIT v_limit
    ) AS p;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'categories', v_categories,
        'items', v_items,
        'empty', jsonb_array_length(v_items) = 0,
        'emptyReason', CASE WHEN jsonb_array_length(v_items) = 0 THEN 'NO_MALL_PRODUCTS' ELSE NULL END
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.mall_category(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_category_text text := btrim(COALESCE(v_query->>'categoryId', ''));
    v_category bigint := NULL;
    v_search text := btrim(COALESCE(v_query->>'keyword', ''));
    v_page_text text := btrim(COALESCE(v_query->>'page', ''));
    v_page_size_text text := btrim(COALESCE(v_query->>'pageSize', ''));
    v_page integer;
    v_page_size integer;
    v_result jsonb;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    IF v_category_text <> '' THEN
        IF v_category_text !~ '^[0-9]{1,18}$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '分类不合法');
        END IF;
        v_category := v_category_text::bigint;
    END IF;
    IF char_length(v_search) > 64 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '关键词过长');
    END IF;
    IF v_page_text <> '' AND v_page_text !~ '^[0-9]{1,5}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '页码不合法');
    END IF;
    IF v_page_size_text <> '' AND v_page_size_text !~ '^[0-9]{1,3}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '分页大小不合法');
    END IF;
    v_page := CASE WHEN v_page_text = '' THEN 1 ELSE GREATEST(LEAST(v_page_text::integer, 10000), 1) END;
    v_page_size := CASE WHEN v_page_size_text = '' THEN 20 ELSE GREATEST(LEAST(v_page_size_text::integer, 100), 1) END;
    WITH matched AS (
        SELECT p.*
        FROM cbos.products AS p
        LEFT JOIN cbos.product_categories AS c0
            ON c0.id = p.category_id AND c0.tenant_id = p.tenant_id
        WHERE p.tenant_id = p_tenant_id AND p.status = 1 AND p.mall_visible
          AND (v_category IS NULL OR p.category_id = v_category OR c0.parent_id = v_category)
          AND (v_search = ''
               OR position(lower(v_search) IN lower(p.title)) > 0
               OR position(lower(v_search) IN lower(COALESCE(p.summary, ''))) > 0)
    ), paged AS (
        SELECT * FROM matched ORDER BY sort ASC, id DESC LIMIT v_page_size OFFSET (v_page - 1) * v_page_size
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', p.id, 'title', p.title, 'summary', p.summary, 'cover', p.cover,
                'images', COALESCE(p.images, '[]'::jsonb),
                'suggestPriceCents', p.suggest_price_cents, 'mallChannel', p.mall_channel,
                'stock', COALESCE((
                    SELECT SUM(st.stock_qty)::integer
                    FROM cbos.product_skus AS s
                    JOIN cbos.sku_store_stock AS st ON st.tenant_id = s.tenant_id AND st.sku_id = s.id
                    WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1
                ), 0)
            ) ORDER BY p.sort ASC, p.id DESC)
            FROM paged AS p
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM matched),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    v_result := v_result || jsonb_build_object(
        'empty', (v_result->>'total')::integer = 0,
        'emptyReason', CASE WHEN (v_result->>'total')::integer = 0 THEN 'NO_MATCHED_PRODUCTS' ELSE NULL END
    );
    RETURN jsonb_build_object('ok', true, 'data', v_result);
END;
$$;

CREATE OR REPLACE FUNCTION public.mall_detail(p_tenant_id bigint, p_spu_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_item jsonb;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 OR p_spu_id IS NULL OR p_spu_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品标识不合法');
    END IF;
    SELECT jsonb_build_object(
        'id', p.id, 'title', p.title, 'summary', p.summary, 'details', p.details,
        'categoryId', p.category_id, 'categoryName', c.name,
        'brandId', p.brand_id, 'brandName', b.name,
        'suggestPriceCents', p.suggest_price_cents, 'cover', p.cover,
        'images', COALESCE(p.images, '[]'::jsonb), 'mallChannel', p.mall_channel,
        'stock', COALESCE((
            SELECT SUM(st.stock_qty)::integer
            FROM cbos.product_skus AS s
            JOIN cbos.sku_store_stock AS st ON st.tenant_id = s.tenant_id AND st.sku_id = s.id
            WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1
        ), 0),
        'skuCount', (
            SELECT COUNT(*)::integer FROM cbos.product_skus AS s
            WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1
        ),
        'skus', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', s.id, 'specName', s.spec_name, 'specValue', s.spec_value::text,
                'priceCents', s.price_cents,
                'stock', COALESCE((
                    SELECT SUM(st.stock_qty)::integer FROM cbos.sku_store_stock AS st
                    WHERE st.tenant_id = s.tenant_id AND st.sku_id = s.id
                ), 0),
                'image', s.image
            ) ORDER BY s.id)
            FROM cbos.product_skus AS s
            WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1
        ), '[]'::jsonb),
        'attributes', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('attributeId', a.attribute_id, 'value', a.value) ORDER BY a.id)
            FROM cbos.product_spu_attributes AS a
            WHERE a.tenant_id = p.tenant_id AND a.spu_id = p.id
        ), '[]'::jsonb)
    ) INTO v_item
    FROM cbos.products AS p
    LEFT JOIN cbos.product_categories AS c ON c.id = p.category_id AND c.tenant_id = p.tenant_id AND c.status = 1
    LEFT JOIN cbos.product_brands AS b ON b.id = p.brand_id AND b.tenant_id = p.tenant_id AND b.status = 1
    WHERE p.tenant_id = p_tenant_id AND p.id = p_spu_id AND p.status = 1 AND p.mall_visible
    LIMIT 1;
    IF v_item IS NULL THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'item', NULL, 'empty', true, 'emptyReason', 'PRODUCT_NOT_AVAILABLE'
        ));
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'item', v_item, 'empty', false, 'emptyReason', NULL
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.mall_freight_template_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_items jsonb;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', f.id, 'name', f.name, 'rule', f.rule_json, 'status', f.status,
        'isDefault', f.is_default,
        'updatedAt', to_char(f.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY f.is_default DESC, f.id DESC), '[]'::jsonb)
    INTO v_items
    FROM cbos.mall_freight_template AS f
    WHERE f.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'items', v_items,
        'empty', jsonb_array_length(v_items) = 0
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.mall_freight_template_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_id_text text := btrim(COALESCE(v_payload->>'id', ''));
    v_id bigint := NULL;
    v_name text := btrim(COALESCE(v_payload->>'name', ''));
    v_rule jsonb := COALESCE(v_payload->'rule', '{}'::jsonb);
    v_status_text text := NULLIF(btrim(COALESCE(v_payload->>'status', '')), '');
    v_status smallint;
    v_is_default boolean := FALSE;
    v_row cbos.mall_freight_template%ROWTYPE;
    v_amount_key text;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    IF v_name = '' OR char_length(v_name) > 64 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模板名称不能为空且不超过 64 字符');
    END IF;
    IF v_id_text <> '' THEN
        IF v_id_text !~ '^[0-9]{1,18}$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模板 ID 不合法');
        END IF;
        v_id := v_id_text::bigint;
    END IF;
    IF v_status_text IS NOT NULL AND v_status_text NOT IN ('0', '1') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模板状态不合法');
    END IF;
    IF v_payload ? 'isDefault' THEN
        IF jsonb_typeof(v_payload->'isDefault') <> 'boolean' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '默认标记不合法');
        END IF;
        v_is_default := (v_payload->>'isDefault')::boolean;
    END IF;
    IF jsonb_typeof(v_rule) <> 'object' OR octet_length(v_rule::text) > 8192 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '运费规则须为对象且不超过 8KB');
    END IF;
    IF EXISTS (
        SELECT 1 FROM jsonb_object_keys(v_rule) AS k
        WHERE k NOT IN ('kind', 'baseFeeCents', 'extraFeeCents', 'freeThresholdCents', 'regions')
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '运费规则包含未知字段');
    END IF;
    IF v_rule ? 'kind' AND (v_rule->>'kind') NOT IN ('FIXED', 'REGION') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '运费计价方式不合法');
    END IF;
    FOREACH v_amount_key IN ARRAY ARRAY['baseFeeCents', 'extraFeeCents', 'freeThresholdCents'] LOOP
        IF v_rule ? v_amount_key THEN
            IF jsonb_typeof(v_rule->v_amount_key) <> 'number'
                OR (v_rule->>v_amount_key) !~ '^[0-9]{1,10}$'
                OR (v_rule->>v_amount_key)::bigint > 1000000000 THEN
                RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '运费金额不合法');
            END IF;
        END IF;
    END LOOP;
    IF v_rule ? 'regions' THEN
        IF jsonb_typeof(v_rule->'regions') <> 'array'
            OR jsonb_array_length(v_rule->'regions') > 100
            OR EXISTS (
                SELECT 1 FROM jsonb_array_elements(v_rule->'regions') AS e
                WHERE jsonb_typeof(e) <> 'string' OR char_length(e #>> '{}') = 0 OR char_length(e #>> '{}') > 64
            ) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '运费地区列表不合法');
        END IF;
    END IF;
    IF v_id IS NOT NULL THEN
        SELECT * INTO v_row FROM cbos.mall_freight_template AS f
        WHERE f.tenant_id = p_tenant_id AND f.id = v_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '运费模板不存在');
        END IF;
    END IF;
    v_status := CASE
        WHEN v_status_text IS NOT NULL THEN v_status_text::smallint
        WHEN v_id IS NOT NULL THEN v_row.status
        ELSE 1
    END;
    IF v_is_default THEN
        UPDATE cbos.mall_freight_template AS f
        SET is_default = FALSE, updated_at = NOW()
        WHERE f.tenant_id = p_tenant_id AND f.is_default AND (v_id IS NULL OR f.id <> v_id);
    END IF;
    IF v_id IS NULL THEN
        INSERT INTO cbos.mall_freight_template (tenant_id, name, rule_json, status, is_default)
        VALUES (p_tenant_id, v_name, v_rule, v_status, v_is_default)
        RETURNING * INTO v_row;
    ELSE
        UPDATE cbos.mall_freight_template AS f
        SET name = v_name, rule_json = v_rule, status = v_status,
            is_default = v_is_default, updated_at = NOW()
        WHERE f.tenant_id = p_tenant_id AND f.id = v_id
        RETURNING * INTO v_row;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_row.id, 'name', v_row.name, 'rule', v_row.rule_json, 'status', v_row.status,
        'isDefault', v_row.is_default,
        'updatedAt', to_char(v_row.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.customer_address_list(p_tenant_id bigint, p_customer_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_items jsonb;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 OR p_customer_id IS NULL OR p_customer_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '顾客标识不合法');
    END IF;
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', a.id, 'receiver', a.receiver, 'phone', a.phone, 'region', a.region, 'detail', a.detail,
        'isDefault', a.is_default,
        'updatedAt', to_char(a.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY a.is_default DESC, a.updated_at DESC, a.id DESC), '[]'::jsonb)
    INTO v_items
    FROM cbos.customer_address AS a
    WHERE a.tenant_id = p_tenant_id AND a.customer_id = p_customer_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'items', v_items,
        'empty', jsonb_array_length(v_items) = 0
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.customer_address_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_id_text text := btrim(COALESCE(v_payload->>'id', ''));
    v_id bigint := NULL;
    v_customer_text text := btrim(COALESCE(v_payload->>'customerId', ''));
    v_customer bigint;
    v_receiver text := btrim(COALESCE(v_payload->>'receiver', ''));
    v_phone text := btrim(COALESCE(v_payload->>'phone', ''));
    v_region text := btrim(COALESCE(v_payload->>'region', ''));
    v_detail text := btrim(COALESCE(v_payload->>'detail', ''));
    v_is_default boolean := FALSE;
    v_row cbos.customer_address%ROWTYPE;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    IF v_customer_text !~ '^[0-9]{1,18}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '顾客标识不合法');
    END IF;
    v_customer := v_customer_text::bigint;
    IF v_id_text <> '' THEN
        IF v_id_text !~ '^[0-9]{1,18}$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '地址 ID 不合法');
        END IF;
        v_id := v_id_text::bigint;
    END IF;
    IF v_receiver = '' OR char_length(v_receiver) > 64 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '收货人不能为空且不超过 64 字符');
    END IF;
    IF v_phone !~ '^[0-9+\- ]{5,32}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '手机号格式不合法');
    END IF;
    IF char_length(v_region) > 128 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '地区不能超过 128 字符');
    END IF;
    IF v_detail = '' OR char_length(v_detail) > 256 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '详细地址不能为空且不超过 256 字符');
    END IF;
    IF v_payload ? 'isDefault' THEN
        IF jsonb_typeof(v_payload->'isDefault') <> 'boolean' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '默认标记不合法');
        END IF;
        v_is_default := (v_payload->>'isDefault')::boolean;
    END IF;
    IF v_id IS NOT NULL THEN
        SELECT * INTO v_row FROM cbos.customer_address AS a
        WHERE a.tenant_id = p_tenant_id AND a.customer_id = v_customer AND a.id = v_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '地址不存在');
        END IF;
    END IF;
    IF v_is_default THEN
        UPDATE cbos.customer_address AS a
        SET is_default = FALSE, updated_at = NOW()
        WHERE a.tenant_id = p_tenant_id AND a.customer_id = v_customer AND a.is_default
          AND (v_id IS NULL OR a.id <> v_id);
    END IF;
    IF v_id IS NULL THEN
        INSERT INTO cbos.customer_address
            (tenant_id, customer_id, receiver, phone, region, detail, is_default)
        VALUES (p_tenant_id, v_customer, v_receiver, v_phone, v_region, v_detail, v_is_default)
        RETURNING * INTO v_row;
    ELSE
        UPDATE cbos.customer_address AS a
        SET receiver = v_receiver, phone = v_phone, region = v_region, detail = v_detail,
            is_default = v_is_default, updated_at = NOW()
        WHERE a.tenant_id = p_tenant_id AND a.customer_id = v_customer AND a.id = v_id
        RETURNING * INTO v_row;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_row.id, 'receiver', v_row.receiver, 'phone', v_row.phone, 'region', v_row.region,
        'detail', v_row.detail, 'isDefault', v_row.is_default,
        'updatedAt', to_char(v_row.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.customer_address_delete(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_id_text text := btrim(COALESCE(v_payload->>'id', ''));
    v_customer_text text := btrim(COALESCE(v_payload->>'customerId', ''));
    v_id bigint;
    v_customer bigint;
    v_row cbos.customer_address%ROWTYPE;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    IF v_id_text !~ '^[0-9]{1,18}$' OR v_customer_text !~ '^[0-9]{1,18}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '地址或顾客标识不合法');
    END IF;
    v_id := v_id_text::bigint;
    v_customer := v_customer_text::bigint;
    SELECT * INTO v_row FROM cbos.customer_address AS a
    WHERE a.tenant_id = p_tenant_id AND a.customer_id = v_customer AND a.id = v_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '地址不存在');
    END IF;
    DELETE FROM cbos.customer_address AS a
    WHERE a.tenant_id = p_tenant_id AND a.customer_id = v_customer AND a.id = v_id;
    IF v_row.is_default THEN
        UPDATE cbos.customer_address AS a
        SET is_default = TRUE, updated_at = NOW()
        WHERE a.tenant_id = p_tenant_id AND a.customer_id = v_customer
          AND a.id = (
              SELECT a2.id FROM cbos.customer_address AS a2
              WHERE a2.tenant_id = p_tenant_id AND a2.customer_id = v_customer
              ORDER BY a2.updated_at DESC, a2.id DESC
              LIMIT 1
          );
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'deleted', TRUE));
END;
$$;

CREATE OR REPLACE FUNCTION public.quota_counter_get(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_key text := btrim(COALESCE(p_payload->>'key', ''));
    v_period text;
    v_row cbos.quota_counter%ROWTYPE;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    IF v_key NOT IN ('mall_sku', 'mall_order_monthly') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '配额类型不合法');
    END IF;
    v_period := CASE WHEN v_key = 'mall_order_monthly' THEN to_char(NOW(), 'YYYY-MM') ELSE '' END;
    SELECT * INTO v_row FROM cbos.quota_counter AS q
    WHERE q.tenant_id = p_tenant_id AND q.quota_key = v_key AND q.period = v_period;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'key', v_key, 'period', v_period,
        'used', COALESCE(v_row.used, 0),
        'limit', v_row.limit_value
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.quota_counter_increment(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_key text := btrim(COALESCE(v_payload->>'key', ''));
    v_delta_text text := btrim(COALESCE(v_payload->>'delta', ''));
    v_limit_text text := NULLIF(btrim(COALESCE(v_payload->>'limit', '')), '');
    v_delta bigint;
    v_new_limit bigint := NULL;
    v_period text;
    v_row cbos.quota_counter%ROWTYPE;
    v_used bigint;
    v_limit bigint;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    IF v_key NOT IN ('mall_sku', 'mall_order_monthly') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '配额类型不合法');
    END IF;
    IF v_delta_text !~ '^[0-9]{1,9}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '增量不合法');
    END IF;
    v_delta := v_delta_text::bigint;
    IF v_delta < 1 OR v_delta > 100000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '增量超出范围');
    END IF;
    IF v_limit_text IS NOT NULL THEN
        IF v_limit_text !~ '^[0-9]{1,7}$' OR v_limit_text::bigint > 1000000 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '配额上限不合法');
        END IF;
        v_new_limit := v_limit_text::bigint;
    END IF;
    v_period := CASE WHEN v_key = 'mall_order_monthly' THEN to_char(NOW(), 'YYYY-MM') ELSE '' END;
    INSERT INTO cbos.quota_counter (tenant_id, quota_key, period, used)
    VALUES (p_tenant_id, v_key, v_period, 0)
    ON CONFLICT (tenant_id, quota_key, period) DO NOTHING;
    SELECT * INTO v_row FROM cbos.quota_counter AS q
    WHERE q.tenant_id = p_tenant_id AND q.quota_key = v_key AND q.period = v_period FOR UPDATE;
    v_used := v_row.used;
    v_limit := COALESCE(v_new_limit, v_row.limit_value);
    IF v_limit IS NOT NULL AND v_used + v_delta > v_limit THEN
        RETURN jsonb_build_object('ok', false, 'code', 'QUOTA_EXCEEDED', 'message', '配额已用尽或超出上限',
            'data', jsonb_build_object('key', v_key, 'period', v_period, 'used', v_used, 'limit', v_limit));
    END IF;
    UPDATE cbos.quota_counter AS q
    SET used = v_used + v_delta, limit_value = v_limit, updated_at = NOW()
    WHERE q.id = v_row.id
    RETURNING * INTO v_row;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'key', v_key, 'period', v_period, 'used', v_row.used, 'limit', v_row.limit_value
    ));
END;
$$;

REVOKE ALL ON FUNCTION public.scene_code_resolve(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mall_home(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mall_category(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mall_detail(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mall_freight_template_list(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mall_freight_template_upsert(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.customer_address_list(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.customer_address_upsert(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.customer_address_delete(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.quota_counter_get(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.quota_counter_increment(bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.scene_code_resolve(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mall_home(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.mall_category(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.mall_detail(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.mall_freight_template_list(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.mall_freight_template_upsert(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.customer_address_list(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.customer_address_upsert(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.customer_address_delete(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.quota_counter_get(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.quota_counter_increment(bigint, jsonb) TO service_role;
