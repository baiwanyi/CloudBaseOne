-- ============================================================================
-- 0047_aftersale_template_content：售后模板迁移为自定义内容类型 aftersale_template。
--
-- 说明：旧表数据迁移至 cbos.posts(post_type='aftersale_template')，商品外键改指向 cbos.posts(id)，
--       售后模板列表、商品保存校验与公开详情读取统一基于内容表；移除旧表与旧 CRUD RPC。
-- 安全：SECURITY DEFINER、固定 search_path、撤销 PUBLIC 执行权、仅授 service_role；入参走占位符。
-- 幂等：ALTER/CREATE OR REPLACE/DROP IF EXISTS 可重复执行；数据迁移按 slug 冲突更新。
-- ============================================================================

ALTER TABLE cbos.products DROP CONSTRAINT IF EXISTS products_aftersale_template_id_fkey;

WITH legacy AS (
    SELECT id AS legacy_id, tenant_id, title, content, status
    FROM cbos.product_aftersale_templates
),
inserted AS (
    INSERT INTO cbos.posts (tenant_id, post_type, slug, title, content, status, visibility, published_at)
    SELECT tenant_id,
           'aftersale_template',
           'aftersale-template-' || legacy_id::text,
           title,
           content,
           CASE WHEN status = 1 THEN 'published' ELSE 'draft' END,
           'public',
           CASE WHEN status = 1 THEN NOW() ELSE NULL END
    FROM legacy
    ON CONFLICT (tenant_id, post_type, slug) DO UPDATE SET
        title = EXCLUDED.title,
        content = EXCLUDED.content,
        updated_at = NOW()
    RETURNING tenant_id, slug, id
)
UPDATE cbos.products AS p
SET aftersale_template_id = inserted.id
FROM legacy
JOIN inserted ON inserted.tenant_id = legacy.tenant_id
             AND inserted.slug = 'aftersale-template-' || legacy.legacy_id::text
WHERE p.tenant_id = legacy.tenant_id
  AND p.aftersale_template_id = legacy.legacy_id;

ALTER TABLE cbos.products
    ADD CONSTRAINT products_aftersale_template_id_fkey
    FOREIGN KEY (aftersale_template_id) REFERENCES cbos.posts (id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.product_save_full(
    p_tenant_id bigint,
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
            SELECT 1 FROM cbos.posts AS t
            WHERE t.id = v_aftersale_id AND t.tenant_id = p_tenant_id AND t.post_type = 'aftersale_template'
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
        'stock', COALESCE((SELECT SUM(s.stock)::integer FROM cbos.product_skus AS s
                          WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1), 0),
        'skuCount', (SELECT COUNT(*)::integer FROM cbos.product_skus AS s
                     WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1),
        'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'skus', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', s.id, 'specName', s.spec_name, 'specValue', s.spec_value::text,
                'priceCents', s.price_cents, 'stock', s.stock, 'code', s.code, 'image', s.image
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

-- 商品编辑下拉：售后模板改读内容表
CREATE OR REPLACE FUNCTION public.product_aftersale_template_list(
    p_tenant_id bigint,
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
        'publicId', t.public_id,
        'title', t.title,
        'content', t.content,
        'sort', 0,
        'status', CASE WHEN t.status = 'published' THEN 1 ELSE 0 END,
        'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY t.id), '[]'::jsonb)
    FROM cbos.posts AS t
    WHERE t.tenant_id = p_tenant_id
      AND t.post_type = 'aftersale_template'
      AND (COALESCE(p_keyword, '') = '' OR position(lower(p_keyword) IN lower(t.title)) > 0)
$$;

DROP FUNCTION IF EXISTS public.product_aftersale_template_upsert(text, jsonb);
DROP FUNCTION IF EXISTS public.product_aftersale_template_delete(text, bigint);

REVOKE ALL ON FUNCTION public.product_save_full(bigint, text, jsonb, jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_aftersale_template_list(bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_public_product_get(bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.product_save_full(bigint, text, jsonb, jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_aftersale_template_list(bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_public_product_get(bigint, bigint) TO service_role;

DROP TABLE IF EXISTS cbos.product_aftersale_templates;
