-- ============================================================================
-- 0016_member_read_rpc：会员读模型补齐（按客户 ID 查主体与三条账本余额汇总）
-- 复用约定：云函数经 RdbService.rpc 调用；p_tenant_id 由服务端身份推导传入，禁止客户端直传。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC，仅授 service_role；只读不写。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.member_customer_get(p_tenant_id bigint, p_customer_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT public._member_customer_json(c)
    FROM cbos.customer AS c
    WHERE c.tenant_id = p_tenant_id AND c.id = p_customer_id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.member_balance_get(p_tenant_id bigint, p_customer_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'growthAmount', COALESCE((
            SELECT g.after_amount FROM cbos.member_growth_log AS g
            WHERE g.tenant_id = p_tenant_id AND g.customer_id = p_customer_id
            ORDER BY g.id DESC LIMIT 1
        ), 0),
        'pointAmount', COALESCE((
            SELECT p.after_amount FROM cbos.member_point_log AS p
            WHERE p.tenant_id = p_tenant_id AND p.customer_id = p_customer_id
            ORDER BY p.id DESC LIMIT 1
        ), 0),
        'balanceCents', COALESCE((
            SELECT w.balance_cents FROM cbos.member_wallet AS w
            WHERE w.tenant_id = p_tenant_id AND w.customer_id = p_customer_id
            LIMIT 1
        ), 0),
        'bonusBalanceCents', COALESCE((
            SELECT w.bonus_balance_cents FROM cbos.member_wallet AS w
            WHERE w.tenant_id = p_tenant_id AND w.customer_id = p_customer_id
            LIMIT 1
        ), 0),
        'walletVersion', COALESCE((
            SELECT w.version FROM cbos.member_wallet AS w
            WHERE w.tenant_id = p_tenant_id AND w.customer_id = p_customer_id
            LIMIT 1
        ), 0)
    )
$$;

REVOKE ALL ON FUNCTION public.member_customer_get(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.member_balance_get(bigint, bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.member_customer_get(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.member_balance_get(bigint, bigint) TO service_role;
