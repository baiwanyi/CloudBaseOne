-- ============================================================================
-- 0035_order_public_rpc（增量迁移）：订单履约域公开只读 RPC（脱敏订单状态）
--
-- 说明：供小程序等外部程序经公开 JSON 路由只读调用；状态过滤与字段白名单在数据库层强制。
-- 安全：固定 search_path、撤销 PUBLIC 执行权、仅授予 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.order_public_status(p_tenant_id bigint, p_order_no text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'orderNo', o.order_no,
        'status', o.status,
        'statusLabel', CASE o.status
            WHEN 1 THEN '待付款' WHEN 2 THEN '待发货' WHEN 3 THEN '已发货'
            WHEN 4 THEN '已完成' WHEN 5 THEN '退款中' WHEN 6 THEN '已退款' ELSE '已取消'
        END,
        'totalAmountCents', o.total_amount_cents,
        'paidAmountCents', o.paid_amount_cents,
        'createdAt', to_char(o.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'paidAt', to_char(o.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'shippedAt', to_char(o.shipped_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'finishedAt', to_char(o.finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'spuTitle', i.spu_title, 'skuName', i.sku_name,
                'priceCents', i.price_cents, 'quantity', i.quantity, 'totalCents', i.total_cents
            ) ORDER BY i.id)
            FROM cbos.order_items AS i
            WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id
        ), '[]'::jsonb)
    )
    FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.order_no = p_order_no
    LIMIT 1
$$;

-- 权限授权
REVOKE ALL ON FUNCTION public.order_public_status (bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.order_public_status (bigint, text) TO service_role;
