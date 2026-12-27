-- ============================================================================
-- 0033_scene_public_rpc（增量迁移）：场景值分销域公开只读 RPC
--
-- 说明：供小程序等外部程序经公开 JSON 路由只读调用；状态过滤与字段白名单在数据库层强制。
-- 安全：固定 search_path、撤销 PUBLIC 执行权、仅授予 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.scene_public_products(p_tenant_id bigint, p_scene_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'spuId', p.id, 'spuTitle', p.title, 'spuCode', p.code,
        'priceCents', sp.price_cents, 'suggestPriceCents', p.suggest_price_cents,
        'cover', p.cover, 'isRecommend', sp.is_recommend,
        'recommendSort', sp.recommend_sort, 'stock', sp.stock, 'soldCount', sp.sold_count
    ) ORDER BY sp.is_recommend DESC, sp.recommend_sort, sp.id), '[]'::jsonb)
    FROM cbos.scene_products AS sp
    JOIN cbos.products AS p ON p.id = sp.spu_id AND p.tenant_id = sp.tenant_id AND p.status = 1
    WHERE sp.tenant_id = p_tenant_id AND sp.scene_id = p_scene_id
$$;

CREATE OR REPLACE FUNCTION public.scene_public_resolve(p_tenant_id bigint, p_scene_id bigint, p_spu_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'spuId', p.id, 'sceneId', sp.scene_id,
        'priceCents', sp.price_cents, 'stock', sp.stock, 'soldCount', sp.sold_count
    )
    FROM cbos.scene_products AS sp
    JOIN cbos.products AS p ON p.id = sp.spu_id AND p.tenant_id = sp.tenant_id AND p.status = 1
    WHERE sp.tenant_id = p_tenant_id AND sp.scene_id = p_scene_id AND sp.spu_id = p_spu_id
    LIMIT 1
$$;

-- 权限授权
REVOKE ALL ON FUNCTION public.scene_public_products (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.scene_public_resolve (bigint, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.scene_public_products (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.scene_public_resolve (bigint, bigint, bigint) TO service_role;
