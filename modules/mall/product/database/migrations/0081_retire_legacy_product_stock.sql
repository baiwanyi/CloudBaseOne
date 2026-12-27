-- ============================================================================
-- 0081_retire_legacy_product_stock：旧商品库存下线（改读库存域 sku_store_stock，删除旧表/列/RPC）
-- 说明：商品列表/详情与公开查询的 stock 改为汇总 sku_store_stock；SKU 批量替换不再维护旧库存字段。
-- 安全：函数保持 SECURITY DEFINER 与固定 search_path；旧库存 RPC 先删函数再删表列。
-- 幂等：CREATE OR REPLACE 重放新函数；DROP FUNCTION / TABLE / COLUMN 使用 IF EXISTS。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.product_list(p_tenant_id bigint, p_query jsonb)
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
    v_keyword TEXT := btrim(COALESCE(p_query->>'keyword', ''));
    v_category_id BIGINT := NULLIF(p_query->>'categoryId', '')::bigint;
    v_brand_id BIGINT := NULLIF(p_query->>'brandId', '')::bigint;
    v_has_status BOOLEAN := (p_query ? 'status') AND NULLIF(p_query->>'status', '') IS NOT NULL;
    v_status INTEGER := CASE WHEN v_has_status THEN (p_query->>'status')::integer ELSE NULL END;
    v_sort_by TEXT := COALESCE(NULLIF(p_query->>'sortBy', ''), 'sort');
    v_dir TEXT := CASE WHEN lower(COALESCE(p_query->>'sortOrder', 'asc')) = 'desc' THEN 'desc' ELSE 'asc' END;
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT
            p.*,
            c.name AS category_name,
            b.name AS brand_name,
            COALESCE((
                SELECT SUM(st.stock_qty)::integer
                FROM cbos.product_skus AS s
                JOIN cbos.sku_store_stock AS st ON st.tenant_id = s.tenant_id AND st.sku_id = s.id
                WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id
            ), 0) AS stock_total,
            (
                SELECT COUNT(*)::integer FROM cbos.product_skus AS s
                WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id
            ) AS sku_count
        FROM cbos.products AS p
        LEFT JOIN cbos.product_categories AS c ON c.id = p.category_id AND c.tenant_id = p.tenant_id
        LEFT JOIN cbos.product_brands AS b ON b.id = p.brand_id AND b.tenant_id = p.tenant_id
        WHERE p.tenant_id = p_tenant_id
          AND ((NOT v_has_status AND p.status <> -1) OR (v_has_status AND p.status = v_status))
          AND (v_category_id IS NULL OR p.category_id = v_category_id)
          AND (v_brand_id IS NULL OR p.brand_id = v_brand_id)
          AND (v_keyword = ''
               OR position(lower(v_keyword) IN lower(p.title)) > 0
               OR position(lower(v_keyword) IN lower(COALESCE(p.code, ''))) > 0)
    ),
    paged AS (
        SELECT
            f.*,
            row_number() OVER (ORDER BY
                CASE WHEN v_sort_by = 'suggestPrice' AND v_dir = 'asc' THEN f.suggest_price_cents END ASC NULLS LAST,
                CASE WHEN v_sort_by = 'suggestPrice' AND v_dir = 'desc' THEN f.suggest_price_cents END DESC NULLS LAST,
                CASE WHEN v_sort_by = 'title' AND v_dir = 'asc' THEN lower(f.title) END ASC NULLS LAST,
                CASE WHEN v_sort_by = 'title' AND v_dir = 'desc' THEN lower(f.title) END DESC NULLS LAST,
                CASE WHEN v_sort_by = 'createdAt' AND v_dir = 'asc' THEN f.created_at END ASC NULLS LAST,
                CASE WHEN v_sort_by = 'createdAt' AND v_dir = 'desc' THEN f.created_at END DESC NULLS LAST,
                CASE WHEN v_sort_by NOT IN ('suggestPrice', 'title', 'createdAt') AND v_dir = 'desc' THEN f.sort END DESC NULLS LAST,
                CASE WHEN v_sort_by NOT IN ('suggestPrice', 'title', 'createdAt') AND v_dir = 'asc' THEN f.sort END ASC NULLS LAST,
                f.id DESC
            ) AS rn
        FROM filtered AS f
        ORDER BY
            CASE WHEN v_sort_by = 'suggestPrice' AND v_dir = 'asc' THEN f.suggest_price_cents END ASC NULLS LAST,
            CASE WHEN v_sort_by = 'suggestPrice' AND v_dir = 'desc' THEN f.suggest_price_cents END DESC NULLS LAST,
            CASE WHEN v_sort_by = 'title' AND v_dir = 'asc' THEN lower(f.title) END ASC NULLS LAST,
            CASE WHEN v_sort_by = 'title' AND v_dir = 'desc' THEN lower(f.title) END DESC NULLS LAST,
            CASE WHEN v_sort_by = 'createdAt' AND v_dir = 'asc' THEN f.created_at END ASC NULLS LAST,
            CASE WHEN v_sort_by = 'createdAt' AND v_dir = 'desc' THEN f.created_at END DESC NULLS LAST,
            CASE WHEN v_sort_by NOT IN ('suggestPrice', 'title', 'createdAt') AND v_dir = 'desc' THEN f.sort END DESC NULLS LAST,
            CASE WHEN v_sort_by NOT IN ('suggestPrice', 'title', 'createdAt') AND v_dir = 'asc' THEN f.sort END ASC NULLS LAST,
            f.id DESC
        LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', p.id,
                'publicId', p.public_id,
                'title', p.title,
                'code', p.code,
                'categoryId', p.category_id,
                'categoryName', p.category_name,
                'brandId', p.brand_id,
                'brandName', p.brand_name,
                'summary', p.summary,
                'suggestPriceCents', p.suggest_price_cents,
                'hasSku', p.has_sku,
                'cover', p.cover,
                'images', COALESCE(p.images, '[]'::jsonb),
                'status', p.status,
                'mallVisible', p.mall_visible,
                'mallChannel', p.mall_channel,
                'sort', p.sort,
                'stock', p.stock_total,
                'skuCount', p.sku_count,
                'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'updatedAt', to_char(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY p.rn)
            FROM paged AS p
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.product_get(p_tenant_id bigint, p_public_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', p.id,
        'publicId', p.public_id,
        'title', p.title,
        'code', p.code,
        'categoryId', p.category_id,
        'categoryName', c.name,
        'brandId', p.brand_id,
        'brandName', b.name,
        'summary', p.summary,
        'details', p.details,
        'suggestPriceCents', p.suggest_price_cents,
        'hasSku', p.has_sku,
        'cover', p.cover,
        'images', COALESCE(p.images, '[]'::jsonb),
        'status', p.status,
        'mallVisible', p.mall_visible,
        'mallChannel', p.mall_channel,
        'sort', p.sort,
        'stock', COALESCE((
            SELECT SUM(st.stock_qty)::integer
            FROM cbos.product_skus AS s
            JOIN cbos.sku_store_stock AS st ON st.tenant_id = s.tenant_id AND st.sku_id = s.id
            WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id
        ), 0),
        'skuCount', (
            SELECT COUNT(*)::integer FROM cbos.product_skus AS s
            WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id
        ),
        'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'skus', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', s.id,
                'spuId', s.spu_id,
                'specName', s.spec_name,
                'specValue', s.spec_value::text,
                'priceCents', s.price_cents,
                'stock', COALESCE((
                    SELECT SUM(st.stock_qty)::integer
                    FROM cbos.sku_store_stock AS st
                    WHERE st.tenant_id = s.tenant_id AND st.sku_id = s.id
                ), 0),
                'code', s.code,
                'image', s.image,
                'status', s.status,
                'createdAt', to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'updatedAt', to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY s.id)
            FROM cbos.product_skus AS s
            WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id
        ), '[]'::jsonb),
        'attributes', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', a.id,
                'spuId', a.spu_id,
                'attributeId', a.attribute_id,
                'value', a.value,
                'createdAt', to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'updatedAt', to_char(a.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY a.id)
            FROM cbos.product_spu_attributes AS a
            WHERE a.tenant_id = p.tenant_id AND a.spu_id = p.id
        ), '[]'::jsonb)
    )
    FROM cbos.products AS p
    LEFT JOIN cbos.product_categories AS c ON c.id = p.category_id AND c.tenant_id = p.tenant_id
    LEFT JOIN cbos.product_brands AS b ON b.id = p.brand_id AND b.tenant_id = p.tenant_id
    WHERE p.tenant_id = p_tenant_id AND p.public_id = p_public_id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.product_sku_batch_replace(
    p_tenant_id bigint,
    p_spu_id bigint,
    p_operator text,
    p_skus jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_item jsonb;
    v_id BIGINT;
    v_code TEXT;
    v_price BIGINT;
    v_spec_value JSONB;
BEGIN
    PERFORM 1 FROM cbos.products AS p
    WHERE p.id = p_spu_id AND p.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '商品不存在');
    END IF;
    IF p_skus IS NULL OR jsonb_typeof(p_skus) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', 'SKU 列表格式不合法');
    END IF;
    IF EXISTS (
        SELECT 1 FROM (
            SELECT btrim(COALESCE(e->>'code', '')) AS code
            FROM jsonb_array_elements(p_skus) AS e
            WHERE btrim(COALESCE(e->>'code', '')) <> ''
            GROUP BY 1 HAVING COUNT(*) > 1
        ) AS duplicated
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '同一批次 SKU 编码不能重复');
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.product_skus AS s
        JOIN jsonb_array_elements(p_skus) AS e
          ON s.code = NULLIF(btrim(COALESCE(e->>'code', '')), '')
        WHERE s.tenant_id = p_tenant_id AND s.spu_id <> p_spu_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', 'SKU 编码已存在');
    END IF;
    IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_skus) AS e
        WHERE NULLIF(e->>'id', '') IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM cbos.product_skus AS s
            WHERE s.id = (e->>'id')::bigint AND s.spu_id = p_spu_id AND s.tenant_id = p_tenant_id
        )
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', 'SKU 不存在或不属于当前商品');
    END IF;
    -- 删除不再保留的旧 SKU；保留带 id 的 SKU 以维持库存记录关联
    DELETE FROM cbos.product_skus AS s
    WHERE s.tenant_id = p_tenant_id AND s.spu_id = p_spu_id
      AND NOT (s.id IN (
          SELECT NULLIF(e->>'id', '')::bigint
          FROM jsonb_array_elements(p_skus) AS e
          WHERE NULLIF(e->>'id', '') IS NOT NULL
      ));
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_skus) LOOP
        v_id := COALESCE(NULLIF(v_item->>'id', '')::bigint, 0);
        v_code := NULLIF(btrim(COALESCE(v_item->>'code', '')), '');
        v_price := COALESCE(NULLIF(v_item->>'priceCents', '')::bigint, 0);
        v_spec_value := COALESCE(NULLIF(v_item->>'specValue', '')::jsonb, '{}'::jsonb);
        IF v_id > 0 THEN
            UPDATE cbos.product_skus AS s
            SET spec_name = COALESCE(v_item->>'specName', ''), spec_value = v_spec_value,
                price_cents = v_price, code = v_code,
                image = NULLIF(v_item->>'image', ''), updated_at = NOW()
            WHERE s.id = v_id AND s.tenant_id = p_tenant_id;
        ELSE
            INSERT INTO cbos.product_skus
                (tenant_id, spu_id, spec_name, spec_value, price_cents, code, image, status)
            VALUES (p_tenant_id, p_spu_id, COALESCE(v_item->>'specName', ''), v_spec_value,
                    v_price, v_code, NULLIF(v_item->>'image', ''), 1)
            RETURNING id INTO v_id;
        END IF;
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('count', jsonb_array_length(p_skus)));
END;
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

DROP FUNCTION IF EXISTS public.product_stock_lookup(bigint, bigint, text);
DROP FUNCTION IF EXISTS public.product_stock_logs(bigint, bigint, integer, integer);
DROP FUNCTION IF EXISTS public.product_stock_in(bigint, bigint, integer, text, text);
DROP FUNCTION IF EXISTS public.product_stock_adjust(bigint, bigint, integer, text, text);
DROP FUNCTION IF EXISTS public.product_stock_deduct(bigint, bigint, integer, text, text);
DROP FUNCTION IF EXISTS public.product_stock_rollback(bigint, text);

DROP TABLE IF EXISTS cbos.product_stock_logs;

ALTER TABLE cbos.product_skus DROP CONSTRAINT IF EXISTS ck_product_skus_stock;
ALTER TABLE cbos.product_skus DROP COLUMN IF EXISTS stock;
