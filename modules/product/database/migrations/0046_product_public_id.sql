-- ============================================================================
-- 0046_product_public_id：为商品增加不可变 UUID 公开标识并调整详情 RPC。
--
-- 说明：对齐 cbos.posts.public_id 模式，public_id 全局唯一且由数据库生成 UUID v4；
--       内部数字 id 继续用于写入与外键关联，product_get 改按 public_id 定位。
-- 安全：SECURITY DEFINER、固定 search_path、撤销 PUBLIC 执行权、仅授 service_role；入参走占位符。
-- 幂等：ALTER/CREATE OR REPLACE 可重复执行；存量回填仅针对空值。
-- ============================================================================

ALTER TABLE cbos.products ADD COLUMN IF NOT EXISTS public_id TEXT;
UPDATE cbos.products SET public_id = gen_random_uuid()::text WHERE public_id IS NULL;
ALTER TABLE cbos.products ALTER COLUMN public_id SET NOT NULL;
ALTER TABLE cbos.products ALTER COLUMN public_id SET DEFAULT gen_random_uuid()::text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_cbos_products_public_id ON cbos.products (public_id);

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
                SELECT SUM(s.stock)::integer FROM cbos.product_skus AS s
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

REVOKE ALL ON FUNCTION public.product_get(bigint, bigint) FROM PUBLIC, service_role;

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
            SELECT SUM(s.stock)::integer FROM cbos.product_skus AS s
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
                'stock', s.stock,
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

REVOKE ALL ON FUNCTION public.product_list(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_get(bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.product_list(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_get(bigint, text) TO service_role;
