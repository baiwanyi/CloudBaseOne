-- ============================================================================
-- 0091_mall_stock_state：商品库存三态（不暴露具体库存数字）
-- 约定：充足 SUFFICIENT / 即将售罄 LOW / 售罄 SOLD_OUT，由服务端实时计算，端侧不缓存。
-- 安全：SECURITY DEFINER 且仅授 service_role，按 tenant_id 过滤，不返回 stock_qty 或成本。
-- 幂等：CREATE OR REPLACE FUNCTION。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.mall_stock_state(
    p_tenant_id bigint,
    p_spu_id bigint
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = cbos, public
AS $$
    SELECT jsonb_build_object(
        'spuId', p_spu_id,
        'stockState', CASE
            WHEN COALESCE(SUM(st.stock_qty), 0) <= 0 THEN 'SOLD_OUT'
            WHEN COALESCE(SUM(st.stock_qty), 0) <= COALESCE(MAX(st.stock_warning_qty), 0) THEN 'LOW'
            ELSE 'SUFFICIENT'
        END
    )
    FROM cbos.product_skus AS s
    LEFT JOIN cbos.sku_store_stock AS st
        ON st.tenant_id = s.tenant_id AND st.sku_id = s.id
    WHERE s.tenant_id = p_tenant_id AND s.spu_id = p_spu_id AND s.status = 1;
$$;

REVOKE ALL ON FUNCTION public.mall_stock_state(bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mall_stock_state(bigint, bigint) TO service_role;
