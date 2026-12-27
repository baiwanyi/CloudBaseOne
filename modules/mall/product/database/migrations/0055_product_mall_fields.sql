-- ============================================================================
-- 0055_product_mall_fields：商品 SPU 增加商城可见开关与频道字段
--
-- 说明：products 增加 mall_visible（默认 false）与 mall_channel（GENERAL/SEASONAL/CUSTOM），
--       同步重放 product_upsert/product_clone/product_list/product_get 以支持字段读写与返回；
--       商城列表过滤在后续商城模块端点按 mall_visible=true 强制。
-- 幂等：ADD COLUMN IF NOT EXISTS、约束存在性判断、CREATE OR REPLACE FUNCTION。
-- 安全：SECURITY DEFINER 函数沿用既有 ACL，仅 service_role 可执行。
-- ============================================================================

ALTER TABLE cbos.products ADD COLUMN IF NOT EXISTS mall_visible BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE cbos.products ADD COLUMN IF NOT EXISTS mall_channel TEXT NOT NULL DEFAULT 'GENERAL';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'ck_products_mall_channel' AND conrelid = 'cbos.products'::regclass
    ) THEN
        ALTER TABLE cbos.products
            ADD CONSTRAINT ck_products_mall_channel CHECK (mall_channel IN ('GENERAL', 'SEASONAL', 'CUSTOM'));
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.product_upsert(p_tenant_id bigint, p_operator text, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_old cbos.products%ROWTYPE;
    v_title TEXT := btrim(COALESCE(p_payload->>'title', ''));
    v_category_id BIGINT;
    v_brand_id BIGINT;
    v_code TEXT;
    v_summary TEXT;
    v_details TEXT;
    v_suggest BIGINT;
    v_has_sku BOOLEAN;
    v_cover TEXT;
    v_images JSONB;
    v_sort INTEGER;
    v_status INTEGER;
    v_mall_visible BOOLEAN;
    v_mall_channel TEXT;
    v_new_id BIGINT;
BEGIN
    IF v_title = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品标题不能为空');
    END IF;
    IF v_id > 0 THEN
        SELECT * INTO v_old FROM cbos.products AS p
        WHERE p.id = v_id AND p.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '商品不存在');
        END IF;
    END IF;
    IF v_id > 0 THEN
        v_category_id := CASE WHEN p_payload ? 'categoryId'
            THEN NULLIF(p_payload->>'categoryId', '')::bigint ELSE v_old.category_id END;
        v_brand_id := CASE WHEN p_payload ? 'brandId'
            THEN NULLIF(p_payload->>'brandId', '')::bigint ELSE v_old.brand_id END;
        v_code := CASE WHEN p_payload ? 'code'
            THEN NULLIF(btrim(COALESCE(p_payload->>'code', '')), '') ELSE v_old.code END;
        v_summary := CASE WHEN p_payload ? 'summary'
            THEN NULLIF(btrim(COALESCE(p_payload->>'summary', '')), '') ELSE v_old.summary END;
        v_details := CASE WHEN p_payload ? 'details'
            THEN NULLIF(COALESCE(p_payload->>'details', ''), '') ELSE v_old.details END;
        v_suggest := CASE WHEN p_payload ? 'suggestPriceCents'
            THEN COALESCE(NULLIF(p_payload->>'suggestPriceCents', '')::bigint, 0) ELSE v_old.suggest_price_cents END;
        v_has_sku := CASE WHEN p_payload ? 'hasSku'
            THEN COALESCE(NULLIF(p_payload->>'hasSku', '')::boolean, FALSE) ELSE v_old.has_sku END;
        v_cover := CASE WHEN p_payload ? 'cover'
            THEN NULLIF(btrim(COALESCE(p_payload->>'cover', '')), '') ELSE v_old.cover END;
        v_images := CASE WHEN p_payload ? 'images'
            THEN COALESCE(p_payload->'images', '[]'::jsonb) ELSE v_old.images END;
        v_sort := CASE WHEN p_payload ? 'sort'
            THEN COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0) ELSE v_old.sort END;
        v_status := CASE WHEN p_payload ? 'status'
            THEN COALESCE(NULLIF(p_payload->>'status', '')::integer, 1) ELSE v_old.status END;
        v_mall_visible := CASE WHEN p_payload ? 'mallVisible'
            THEN COALESCE(NULLIF(p_payload->>'mallVisible', '')::boolean, FALSE) ELSE v_old.mall_visible END;
        v_mall_channel := CASE WHEN p_payload ? 'mallChannel'
            THEN COALESCE(NULLIF(p_payload->>'mallChannel', ''), 'GENERAL') ELSE v_old.mall_channel END;
    ELSE
        v_category_id := NULLIF(p_payload->>'categoryId', '')::bigint;
        v_brand_id := NULLIF(p_payload->>'brandId', '')::bigint;
        v_code := NULLIF(btrim(COALESCE(p_payload->>'code', '')), '');
        v_summary := NULLIF(btrim(COALESCE(p_payload->>'summary', '')), '');
        v_details := NULLIF(COALESCE(p_payload->>'details', ''), '');
        v_suggest := COALESCE(NULLIF(p_payload->>'suggestPriceCents', '')::bigint, 0);
        v_has_sku := COALESCE(NULLIF(p_payload->>'hasSku', '')::boolean, FALSE);
        v_cover := NULLIF(btrim(COALESCE(p_payload->>'cover', '')), '');
        v_images := COALESCE(p_payload->'images', '[]'::jsonb);
        v_sort := COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0);
        v_status := COALESCE(NULLIF(p_payload->>'status', '')::integer, 1);
        v_mall_visible := COALESCE(NULLIF(p_payload->>'mallVisible', '')::boolean, FALSE);
        v_mall_channel := COALESCE(NULLIF(p_payload->>'mallChannel', ''), 'GENERAL');
    END IF;
    IF v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品状态不合法');
    END IF;
    IF v_mall_channel NOT IN ('GENERAL', 'SEASONAL', 'CUSTOM') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品商城频道不合法');
    END IF;
    IF v_suggest < 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '建议售价不能为负');
    END IF;
    IF v_category_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM cbos.product_categories AS c
        WHERE c.id = v_category_id AND c.tenant_id = p_tenant_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品分类不存在');
    END IF;
    IF v_brand_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM cbos.product_brands AS b
        WHERE b.id = v_brand_id AND b.tenant_id = p_tenant_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品品牌不存在');
    END IF;
    IF v_code IS NOT NULL AND EXISTS (
        SELECT 1 FROM cbos.products AS p
        WHERE p.tenant_id = p_tenant_id AND p.code = v_code AND p.id <> v_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '商品编码已存在');
    END IF;
    IF jsonb_typeof(v_images) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品图片格式不合法');
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.products AS p
        SET category_id = v_category_id, brand_id = v_brand_id, code = v_code, title = v_title,
            summary = v_summary, details = v_details, suggest_price_cents = v_suggest, has_sku = v_has_sku,
            cover = v_cover, images = v_images, mall_visible = v_mall_visible, mall_channel = v_mall_channel, sort = v_sort, status = v_status, updated_at = NOW()
        WHERE p.id = v_id AND p.tenant_id = p_tenant_id;
        IF v_suggest IS DISTINCT FROM v_old.suggest_price_cents THEN
            INSERT INTO cbos.product_price_logs (tenant_id, spu_id, old_price_cents, new_price_cents, operator)
            VALUES (p_tenant_id, v_id, v_old.suggest_price_cents, v_suggest, NULLIF(p_operator, ''));
        END IF;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.products
            (tenant_id, category_id, brand_id, code, title, summary, details, suggest_price_cents,
             has_sku, cover, images, mall_visible, mall_channel, status, sort)
        VALUES (p_tenant_id, v_category_id, v_brand_id, v_code, v_title, v_summary, v_details,
                v_suggest, v_has_sku, v_cover, v_images, v_mall_visible, v_mall_channel, v_status, v_sort)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_clone(p_tenant_id bigint, p_spu_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_src cbos.products%ROWTYPE;
    v_new_id BIGINT;
BEGIN
    SELECT * INTO v_src FROM cbos.products AS p
    WHERE p.id = p_spu_id AND p.tenant_id = p_tenant_id AND p.status <> -1 FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '商品不存在');
    END IF;
    INSERT INTO cbos.products
        (tenant_id, category_id, brand_id, code, title, summary, details, suggest_price_cents,
         has_sku, cover, images, mall_visible, mall_channel, status, sort)
    VALUES (p_tenant_id, v_src.category_id, v_src.brand_id, NULL, v_src.title || '（副本）',
            v_src.summary, v_src.details, v_src.suggest_price_cents, v_src.has_sku, v_src.cover,
            v_src.images, v_src.mall_visible, v_src.mall_channel, 0, v_src.sort)
    RETURNING id INTO v_new_id;
    INSERT INTO cbos.product_spu_attributes (tenant_id, spu_id, attribute_id, value)
    SELECT p_tenant_id, v_new_id, a.attribute_id, a.value
    FROM cbos.product_spu_attributes AS a
    WHERE a.tenant_id = p_tenant_id AND a.spu_id = p_spu_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_get(p_tenant_id bigint, p_spu_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', p.id,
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
    WHERE p.tenant_id = p_tenant_id AND p.id = p_spu_id
    LIMIT 1
$$;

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
