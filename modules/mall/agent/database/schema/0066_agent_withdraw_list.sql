-- ============================================================================
-- 0066_agent_withdraw_list：代理商提现审核队列只读 RPC
-- 约定：按租户与状态分页读取提现申请，供 Web 审核队列展示申请人与审批人。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.agent_withdraw_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_status SMALLINT := NULLIF(v_query->>'status', '')::smallint;
    v_page INTEGER := GREATEST(COALESCE(NULLIF(v_query->>'page', '')::integer, 1), 1);
    v_page_size INTEGER := LEAST(GREATEST(COALESCE(NULLIF(v_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_result jsonb;
BEGIN
    IF v_status IS NOT NULL AND v_status NOT IN (0, 1, 2) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '提现状态不合法');
    END IF;
    WITH filtered AS (
        SELECT w.*, a.agent_no, a.name AS agent_name FROM cbos.agent_withdraw AS w
        JOIN cbos.agent AS a ON a.id = w.agent_id AND a.tenant_id = w.tenant_id
        WHERE w.tenant_id = p_tenant_id AND (v_status IS NULL OR w.status = v_status)
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', w.id, 'agentId', w.agent_id, 'agentNo', w.agent_no, 'agentName', w.agent_name,
                'amountCents', w.amount_cents, 'status', w.status,
                'applyBy', w.apply_by, 'auditBy', w.audit_by, 'auditDiffJson', w.audit_diff_json,
                'createdAt', to_char(w.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY w.created_at DESC, w.id DESC)
            FROM (SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset) AS w
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.agent_withdraw_list(bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.agent_withdraw_list(bigint, jsonb) TO service_role;
