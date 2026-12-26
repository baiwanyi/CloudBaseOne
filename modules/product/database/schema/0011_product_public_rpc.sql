-- ============================================================================
-- 0011_product_public_rpc：商品域公开只读 RPC（小程序等外部程序）
--
-- 说明：供小程序等外部程序经公开 JSON 路由只读调用；状态过滤与字段白名单在数据库层强制。
-- 安全：固定 search_path、撤销 PUBLIC 执行权、仅授予 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.product_public_categories(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', c.id, 'parentId', c.parent_id, 'name', c.name,
        'image', c.image, 'sort', c.sort
    ) ORDER BY c.sort, c.id), '[]'::jsonb)
    FROM cbos.product_categories AS c
    WHERE c.tenant_id = p_tenant_id AND c.status = 1
$$;

CREATE OR REPLACE FUNCTION public.product_public_brands(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', b.id, 'name', b.name, 'image', b.image, 'description', b.description
    ) ORDER BY b.sort, b.id), '[]'::jsonb)
    FROM cbos.product_brands AS b
    WHERE b.tenant_id = p_tenant_id AND b.status = 1
$$;

CREATE OR REPLACE FUNCTION public.product_public_products_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_page INTEGER := GREATEST(COALESCE(NULLIF(p_query->>'page', '')::integer, 1), 1);
    v_page_size INTEGER := LEAST(GREATEST(COALESCE(NULLIF(p_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_category_id BIGINT := NULLIF(p_query->>'categoryId', '')::bigint;
    v_brand_id BIGINT := NULLIF(p_query->>'brandId', '')::bigint;
    v_keyword TEXT := btrim(COALESCE(p_query->>'keyword', ''));
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT p.*, c.name AS category_name, b.name AS brand_name,
               COALESCE((SELECT SUM(st.stock_qty)::integer
                         FROM cbos.product_skus AS s
                         JOIN cbos.sku_store_stock AS st ON st.tenant_id = s.tenant_id AND st.sku_id = s.id
                         WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1), 0) AS stock_total,
               (SELECT COUNT(*)::integer FROM cbos.product_skus AS s
                WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1) AS sku_count
        FROM cbos.products AS p
        LEFT JOIN cbos.product_categories AS c ON c.id = p.category_id AND c.tenant_id = p.tenant_id AND c.status = 1
        LEFT JOIN cbos.product_brands AS b ON b.id = p.brand_id AND b.tenant_id = p.tenant_id AND b.status = 1
        WHERE p.tenant_id = p_tenant_id AND p.status = 1
          AND (v_category_id IS NULL OR p.category_id = v_category_id)
          AND (v_brand_id IS NULL OR p.brand_id = v_brand_id)
          AND (v_keyword = '' OR position(lower(v_keyword) IN lower(p.title)) > 0)
    ),
    paged AS (
        SELECT * FROM filtered ORDER BY sort ASC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', p.id, 'title', p.title, 'code', p.code,
                'categoryId', p.category_id, 'categoryName', p.category_name,
                'brandId', p.brand_id, 'brandName', p.brand_name,
                'summary', p.summary, 'suggestPriceCents', p.suggest_price_cents,
                'hasSku', p.has_sku, 'cover', p.cover, 'images', COALESCE(p.images, '[]'::jsonb),
                'sort', p.sort, 'stock', p.stock_total, 'skuCount', p.sku_count,
                'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY p.sort, p.id DESC)
            FROM paged AS p
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.product_public_product_get(p_tenant_id bigint, p_spu_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', p.id, 'title', p.title, 'code', p.code,
        'categoryId', p.category_id, 'categoryName', c.name,
        'brandId', p.brand_id, 'brandName', b.name,
        'summary', p.summary, 'details', p.details, 'suggestPriceCents', p.suggest_price_cents,
        'hasSku', p.has_sku, 'cover', p.cover, 'images', COALESCE(p.images, '[]'::jsonb),
        'sort', p.sort,
        'stock', COALESCE((SELECT SUM(st.stock_qty)::integer
                          FROM cbos.product_skus AS s
                          JOIN cbos.sku_store_stock AS st ON st.tenant_id = s.tenant_id AND st.sku_id = s.id
                          WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1), 0),
        'skuCount', (SELECT COUNT(*)::integer FROM cbos.product_skus AS s
                     WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1),
        'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'skus', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', s.id, 'specName', s.spec_name, 'specValue', s.spec_value::text,
                'priceCents', s.price_cents, 'stock', COALESCE((SELECT SUM(st.stock_qty)::integer FROM cbos.sku_store_stock AS st WHERE st.tenant_id = s.tenant_id AND st.sku_id = s.id), 0), 'code', s.code, 'image', s.image
            ) ORDER BY s.id)
            FROM cbos.product_skus AS s
            WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1
        ), '[]'::jsonb),
        'attributes', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('attributeId', a.attribute_id, 'value', a.value) ORDER BY a.id)
            FROM cbos.product_spu_attributes AS a
            WHERE a.tenant_id = p.tenant_id AND a.spu_id = p.id
        ), '[]'::jsonb),
        'aftersaleTemplate', (
            SELECT jsonb_build_object('title', t.title, 'content', t.content)
            FROM cbos.posts AS t
            WHERE t.id = p.aftersale_template_id AND t.tenant_id = p_tenant_id AND t.post_type = 'aftersale_template' AND t.status = 'published' LIMIT 1
        )
    )
    FROM cbos.products AS p
    LEFT JOIN cbos.product_categories AS c ON c.id = p.category_id AND c.tenant_id = p.tenant_id AND c.status = 1
    LEFT JOIN cbos.product_brands AS b ON b.id = p.brand_id AND b.tenant_id = p.tenant_id AND b.status = 1
    WHERE p.tenant_id = p_tenant_id AND p.id = p_spu_id AND p.status = 1
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.product_public_attributes(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', a.id, 'groupId', a.group_id, 'groupName', g.name,
        'name', a.name, 'inputType', a.input_type, 'isRequired', a.is_required,
        'presetValues', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('id', v.id, 'value', v.value) ORDER BY v.sort, v.id)
            FROM cbos.product_attribute_values AS v
            WHERE v.tenant_id = a.tenant_id AND v.attribute_id = a.id AND v.status = 1
        ), '[]'::jsonb)
    ) ORDER BY g.sort, a.sort, a.id), '[]'::jsonb)
    FROM cbos.product_attributes AS a
    JOIN cbos.product_attribute_groups AS g ON g.id = a.group_id AND g.tenant_id = a.tenant_id AND g.status = 1
    WHERE a.tenant_id = p_tenant_id AND a.status = 1
$$;

-- 权限授权
REVOKE ALL ON FUNCTION public.product_public_categories (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_public_brands (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_public_products_list (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_public_product_get (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_public_attributes (bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.product_public_categories (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_public_brands (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_public_products_list (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_public_product_get (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_public_attributes (bigint) TO service_role;
