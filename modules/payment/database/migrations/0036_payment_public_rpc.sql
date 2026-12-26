-- ============================================================================
-- 0036_payment_public_rpc（增量迁移）：支付体系域公开只读 RPC（脱敏支付状态）
--
-- 说明：供小程序等外部程序经公开 JSON 路由只读调用；状态过滤与字段白名单在数据库层强制。
-- 安全：固定 search_path、撤销 PUBLIC 执行权、仅授予 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.payment_public_status(p_tenant_id bigint, p_out_trade_no text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'outTradeNo', p.out_trade_no,
        'status', p.status,
        'amountCents', p.amount_cents,
        'paidAt', to_char(p.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )
    FROM cbos.payment AS p
    WHERE p.tenant_id = p_tenant_id AND p.out_trade_no = p_out_trade_no
    LIMIT 1
$$;

-- 权限授权
REVOKE ALL ON FUNCTION public.payment_public_status (bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.payment_public_status (bigint, text) TO service_role;
