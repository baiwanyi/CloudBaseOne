-- ============================================================================
-- 0041_credit_pack_reconcile：租户积分加量包发放与对账 RPC
-- 复用约定：加量包按目录定价与有效期调用 credit_grant 发放；对账以账户可用+冻结与流水累计、冻结合计与待提交预留比对。
-- 安全：SECURITY DEFINER + 固定 search_path；仅按 p_tenant_id 过滤；撤销 PUBLIC 仅授 service_role。
-- 幂等：加量包发放复用 credit_grant 的 (tenant_id, idempotency_key) 幂等；对账为只读检查。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.credit_pack_apply(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_code text := btrim(COALESCE(v_payload->>'packCode', ''));
    v_key text := btrim(COALESCE(v_payload->>'idempotencyKey', ''));
    v_ref text := NULLIF(btrim(COALESCE(v_payload->>'refId', '')), '');
    v_pack cbos.credit_pack%ROWTYPE;
    v_expires_ms bigint;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    IF v_code !~ '^[a-z0-9_]{2,32}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '加量包编码不合法');
    END IF;
    IF v_key !~ '^[A-Za-z0-9_.:-]{1,128}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '幂等键不合法');
    END IF;
    SELECT * INTO v_pack FROM cbos.credit_pack AS k WHERE k.code = v_code AND k.status = 1;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PACK_NOT_FOUND', 'message', '加量包不存在或已停用');
    END IF;
    v_expires_ms := (EXTRACT(EPOCH FROM (NOW() + (v_pack.validity_days * INTERVAL '1 day'))) * 1000)::bigint;
    RETURN public.credit_grant(p_tenant_id, jsonb_build_object(
        'source', 'PACK',
        'amount', v_pack.amount,
        'idempotencyKey', v_key,
        'expiresAt', v_expires_ms,
        'detail', jsonb_build_object('packCode', v_pack.code, 'priceCents', v_pack.price_cents),
        'refId', v_ref
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.credit_reconcile(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_account cbos.credit_account%ROWTYPE;
    v_available bigint := 0;
    v_frozen bigint := 0;
    v_ledger_sum bigint;
    v_pending bigint;
    v_balance bigint;
    v_issues jsonb := '[]'::jsonb;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    SELECT * INTO v_account FROM cbos.credit_account AS a WHERE a.tenant_id = p_tenant_id;
    IF FOUND THEN
        v_available := v_account.available;
        v_frozen := v_account.frozen;
    END IF;
    SELECT COALESCE(SUM(l.delta), 0)::bigint INTO v_ledger_sum
    FROM cbos.credit_ledger AS l WHERE l.tenant_id = p_tenant_id;
    SELECT COALESCE(SUM(c.amount), 0)::bigint INTO v_pending
    FROM cbos.credit_consumption AS c
    WHERE c.tenant_id = p_tenant_id AND c.status = 'AUTH';
    v_balance := v_available + v_frozen;
    IF v_balance <> v_ledger_sum THEN
        v_issues := v_issues || jsonb_build_array(jsonb_build_object(
            'code', 'LEDGER_BALANCE_MISMATCH',
            'message', '账户可用与冻结合计与流水累计不一致',
            'expected', v_ledger_sum,
            'actual', v_balance
        ));
    END IF;
    IF v_frozen <> v_pending THEN
        v_issues := v_issues || jsonb_build_array(jsonb_build_object(
            'code', 'FROZEN_MISMATCH',
            'message', '冻结积分与待提交预留合计不一致',
            'expected', v_pending,
            'actual', v_frozen
        ));
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'tenantId', p_tenant_id,
        'checkedAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'consistent', jsonb_array_length(v_issues) = 0,
        'account', jsonb_build_object('available', v_available, 'frozen', v_frozen),
        'ledgerDeltaSum', v_ledger_sum,
        'pendingReserveAmount', v_pending,
        'issues', v_issues
    ));
END;
$$;

REVOKE ALL ON FUNCTION public.credit_pack_apply(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.credit_reconcile(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.credit_pack_apply(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.credit_reconcile(bigint) TO service_role;
