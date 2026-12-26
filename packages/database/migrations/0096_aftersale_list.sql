-- ============================================================================
-- 0045_aftersale_list：商城售后审核队列只读 RPC
-- 约定：按租户与状态分页读取售后单，供 Web 审核队列展示申请/审批人与审计差异。
-- 安全：SECURITY DEFINER + 固定 search_path + 仅授 service_role；不跨租户读取。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.after_sale_list(p_tenant_id bigint, p_query jsonb)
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
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '售后状态不合法');
    END IF;
    WITH filtered AS (
        SELECT a.* FROM cbos.after_sale_order AS a
        WHERE a.tenant_id = p_tenant_id
          AND (v_status IS NULL OR a.status = v_status)
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', a.id,
                'orderId', a.order_id,
                'customerId', a.customer_id,
                'type', a.type,
                'reason', a.reason,
                'status', a.status,
                'refundAmountCents', a.refund_amount_cents,
                'submitBy', a.submit_by,
                'auditBy', a.audit_by,
                'refundNo', a.refund_no,
                'auditDiffJson', a.audit_diff_json,
                'createdAt', to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'auditedAt', to_char(a.audited_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY a.created_at DESC, a.id DESC)
            FROM (SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset) AS a
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.after_sale_list(bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.after_sale_list(bigint, jsonb) TO service_role;
