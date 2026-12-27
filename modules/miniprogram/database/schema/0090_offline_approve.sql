-- ============================================================================
-- 0090_offline_approve：离线草稿店长核对+财务复核转正式单与超时对账 sweep
-- 约定：同一草稿的店长核对与财务复核必须由不同人员完成；仅 status=0 草稿可处理。
-- 安全：函数 SECURITY DEFINER 且仅授 service_role；按 tenant_id 强制归属，审计写入 error_reason。
-- 幂等：CREATE OR REPLACE FUNCTION；重复审批返回 CONFLICT，不覆盖原审计。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.offline_draft_approve(
    p_tenant_id bigint,
    p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_manager TEXT := NULLIF(btrim(COALESCE(p_payload->>'storeManagerUid', '')), '');
    v_finance TEXT := NULLIF(btrim(COALESCE(p_payload->>'financeUid', '')), '');
BEGIN
    IF v_id IS NULL OR v_manager IS NULL OR v_finance IS NULL OR v_manager = v_finance THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '店长核对与财务复核须由不同人员完成');
    END IF;
    UPDATE cbos.offline_draft AS d
       SET status = 1,
           error_reason = '店长核对:' || v_manager || ';财务复核:' || v_finance,
           resolved_at = NOW()
     WHERE d.id = v_id AND d.tenant_id = p_tenant_id AND d.status = 0;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '补录单不存在或已处理');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'status', 1));
END;
$$;

CREATE OR REPLACE FUNCTION public.offline_draft_sweep(
    p_tenant_id bigint,
    p_limit integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_ids bigint[];
BEGIN
    IF p_tenant_id <= 0 THEN
        RAISE EXCEPTION 'INVALID_PARAMS';
    END IF;
    WITH stale AS (
        SELECT id FROM cbos.offline_draft
        WHERE tenant_id = p_tenant_id AND status = 0
          AND created_at < NOW() - INTERVAL '24 hours'
        ORDER BY created_at ASC
        LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100)
        FOR UPDATE SKIP LOCKED
    )
    UPDATE cbos.offline_draft AS d
       SET status = 2, error_reason = 'AWAITING_CONFIRM', resolved_at = NOW()
      FROM stale
     WHERE d.id = stale.id
    RETURNING ARRAY_AGG(d.id) INTO v_ids;
    RETURN jsonb_build_object('count', COALESCE(array_length(v_ids, 1), 0), 'ids', COALESCE(v_ids, '{}'::bigint[]));
END;
$$;

REVOKE ALL ON FUNCTION public.offline_draft_approve(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.offline_draft_sweep(bigint, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.offline_draft_approve(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.offline_draft_sweep(bigint, integer) TO service_role;
