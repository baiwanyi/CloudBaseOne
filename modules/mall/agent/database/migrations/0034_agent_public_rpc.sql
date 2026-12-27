-- ============================================================================
-- 0034_agent_public_rpc（增量迁移）：代理商体系域公开只读 RPC
--
-- 说明：供小程序等外部程序经公开 JSON 路由只读调用；状态过滤与字段白名单在数据库层强制。
-- 安全：固定 search_path、撤销 PUBLIC 执行权、仅授予 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.agent_public_scopes(p_tenant_id bigint, p_agent_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', s.id, 'type', s.type, 'refId', s.ref_id, 'refCode', s.ref_code
    ) ORDER BY s.type, s.id), '[]'::jsonb)
    FROM cbos.agent_product_scopes AS s
    WHERE s.tenant_id = p_tenant_id AND s.agent_id = p_agent_id
$$;

-- 权限授权
REVOKE ALL ON FUNCTION public.agent_public_scopes (bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.agent_public_scopes (bigint, bigint) TO service_role;
