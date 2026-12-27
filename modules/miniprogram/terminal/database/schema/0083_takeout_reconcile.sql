-- ============================================================================
-- 0083_takeout_reconcile：外卖手工订单日终对账模板
-- 约定：按渠道汇总手工录入订单金额与已支付账本金额，标记差额供人工复核；
--       导出摘要不含收货信息与渠道凭据，仅输出聚合口径。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.takeout_reconcile(p_tenant_id bigint, p_date text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_date DATE := COALESCE(NULLIF(btrim(p_date), '')::date, (NOW() AT TIME ZONE 'UTC')::date);
BEGIN
    RETURN jsonb_build_object('ok', true, 'data', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'channelCode', agg.channel_code,
            'importedCount', agg.imported_count,
            'importedCents', agg.imported_cents,
            'paidCount', agg.paid_count,
            'paidCents', agg.paid_cents,
            'diffCents', agg.imported_cents - agg.paid_cents
        ) ORDER BY agg.channel_code)
        FROM (
            SELECT t.channel_code,
                   COUNT(*)::integer AS imported_count,
                   SUM(t.amount_cents)::bigint AS imported_cents,
                   COUNT(*) FILTER (WHERE t.status IN ('PAID', 'RECONCILED'))::integer AS paid_count,
                   COALESCE(SUM(t.amount_cents) FILTER (WHERE t.status IN ('PAID', 'RECONCILED')), 0)::bigint AS paid_cents
            FROM cbos.takeout_order AS t
            WHERE t.tenant_id = p_tenant_id AND (t.created_at AT TIME ZONE 'UTC')::date = v_date
            GROUP BY t.channel_code
        ) AS agg
    ), '[]'::jsonb));
END;
$$;

REVOKE ALL ON FUNCTION public.takeout_reconcile(bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.takeout_reconcile(bigint, text) TO service_role;
