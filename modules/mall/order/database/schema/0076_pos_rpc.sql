-- ============================================================================
-- 0076_pos_rpc：收银台折扣权限校验、应付试算与超限二次授权 RPC
-- 约定：基础价 → 单品折扣 → 整单折扣 → 抹零，全部按服务端权限上限校验；
--       任一折扣或抹零超限返回 AUTHORIZATION_REQUIRED，需店主二次授权后才能下单。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role；金额整数分、折扣千分比整数。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.pos_discount_policy_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_store_id BIGINT := NULLIF(p_payload->>'storeId', '')::bigint;
    v_role TEXT := NULLIF(btrim(COALESCE(p_payload->>'roleCode', '')), '');
    v_item INTEGER := COALESCE(NULLIF(p_payload->>'maxItemDiscountMilli', '')::integer, 0);
    v_order INTEGER := COALESCE(NULLIF(p_payload->>'maxOrderDiscountMilli', '')::integer, 0);
    v_round INTEGER := COALESCE(NULLIF(p_payload->>'maxRoundCents', '')::integer, 0);
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
BEGIN
    IF v_role NOT IN ('platform_admin', 'tenant_owner', 'store_manager', 'cashier', 'finance', 'support')
       OR v_item < 0 OR v_item > 1000 OR v_order < 0 OR v_order > 1000
       OR v_round < 0 OR v_round > 99 OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '收银折扣权限参数不合法');
    END IF;
    INSERT INTO cbos.pos_discount_policy
        (tenant_id, store_id, role_code, max_item_discount_milli, max_order_discount_milli, max_round_cents, status)
    VALUES (p_tenant_id, v_store_id, v_role, v_item, v_order, v_round, v_status)
    ON CONFLICT (tenant_id, store_id, role_code) DO UPDATE
        SET max_item_discount_milli = EXCLUDED.max_item_discount_milli,
            max_order_discount_milli = EXCLUDED.max_order_discount_milli,
            max_round_cents = EXCLUDED.max_round_cents,
            status = EXCLUDED.status, updated_at = NOW();
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('roleCode', v_role, 'storeId', v_store_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.pos_discount_policy_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', p.id, 'storeId', p.store_id, 'roleCode', p.role_code,
            'maxItemDiscountMilli', p.max_item_discount_milli,
            'maxOrderDiscountMilli', p.max_order_discount_milli,
            'maxRoundCents', p.max_round_cents, 'status', p.status
        ) ORDER BY p.id)
        FROM cbos.pos_discount_policy AS p WHERE p.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.pos_checkout_preview(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_store_id BIGINT := NULLIF(p_payload->>'storeId', '')::bigint;
    v_role TEXT := NULLIF(btrim(COALESCE(p_payload->>'roleCode', '')), '');
    v_scan_mode TEXT := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'scanMode', '')), ''), 'SCAN');
    v_order_milli INTEGER := COALESCE(NULLIF(p_payload->>'orderDiscountMilli', '')::integer, 0);
    v_round BIGINT := COALESCE(NULLIF(p_payload->>'roundCents', '')::bigint, 0);
    v_items JSONB := p_payload->'items';
    v_item JSONB;
    v_sku jsonb;
    v_milli INTEGER;
    v_price BIGINT;
    v_qty INTEGER;
    v_goods BIGINT := 0;
    v_item_discount BIGINT := 0;
    v_after_item BIGINT;
    v_order_discount BIGINT;
    v_after_order BIGINT;
    v_round_applied BIGINT;
    v_payable BIGINT;
    v_max_item INTEGER := 0;
    v_max_order INTEGER := 0;
    v_max_round INTEGER := 0;
    v_lines JSONB := '[]'::jsonb;
BEGIN
    IF v_role NOT IN ('platform_admin', 'tenant_owner', 'store_manager', 'cashier', 'finance', 'support')
       OR v_scan_mode NOT IN ('SCAN', 'PRESENT')
       OR v_order_milli < 0 OR v_order_milli > 1000 OR v_round < 0 OR v_round > 99
       OR v_items IS NULL OR jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) = 0
       OR jsonb_array_length(v_items) > 50 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '收银试算参数不合法');
    END IF;
    SELECT p.max_item_discount_milli, p.max_order_discount_milli, p.max_round_cents
      INTO v_max_item, v_max_order, v_max_round
      FROM cbos.pos_discount_policy AS p
     WHERE p.tenant_id = p_tenant_id AND p.role_code = v_role AND p.status = 1
       AND (p.store_id = v_store_id OR (v_store_id IS NULL AND p.store_id IS NULL))
     ORDER BY p.store_id NULLS LAST LIMIT 1;
    IF NOT FOUND THEN
        v_max_item := 0; v_max_order := 0; v_max_round := 0;
    END IF;
    IF v_order_milli > v_max_order OR v_round > v_max_round THEN
        RETURN jsonb_build_object('ok', false, 'code', 'AUTHORIZATION_REQUIRED', 'message', '整单折扣或抹零超出角色权限，需店主二次授权');
    END IF;
    FOR v_item IN SELECT value FROM jsonb_array_elements(v_items) LOOP
        v_sku := public.product_sku_resolve_for_order(
            p_tenant_id, NULLIF(v_item->>'skuId', '')::bigint
        );
        v_qty := COALESCE(NULLIF(v_item->>'quantity', '')::integer, 0);
        v_milli := COALESCE(NULLIF(v_item->>'itemDiscountMilli', '')::integer, 0);
        IF v_sku IS NULL OR v_qty <= 0 OR v_qty > 999 OR v_milli < 0 OR v_milli > 1000 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品行或单品折扣不合法');
        END IF;
        IF (v_sku->>'skuStatus')::integer <> 1 OR (v_sku->>'spuStatus')::integer <> 1 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '部分商品已下架');
        END IF;
        IF v_milli > v_max_item THEN
            RETURN jsonb_build_object('ok', false, 'code', 'AUTHORIZATION_REQUIRED', 'message', '单品折扣超出角色权限，需店主二次授权');
        END IF;
        v_price := (v_sku->>'priceCents')::bigint;
        v_goods := v_goods + v_price * v_qty;
        v_item_discount := v_item_discount + round(v_price * v_qty::numeric * v_milli / 1000.0)::bigint;
        v_lines := v_lines || jsonb_build_array(jsonb_build_object(
            'skuId', (v_sku->>'id')::bigint, 'spuTitle', v_sku->>'title',
            'priceCents', v_price, 'quantity', v_qty,
            'itemDiscountMilli', v_milli
        ));
    END LOOP;
    v_after_item := GREATEST(v_goods - v_item_discount, 0);
    v_order_discount := floor(v_after_item::numeric * v_order_milli / 1000.0)::bigint;
    v_after_order := GREATEST(v_after_item - v_order_discount, 0);
    v_round_applied := LEAST(v_round, v_after_order % 100);
    v_payable := v_after_order - v_round_applied;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'scanMode', v_scan_mode, 'goodsCents', v_goods,
        'itemDiscountCents', v_item_discount, 'orderDiscountCents', v_order_discount,
        'roundCents', v_round_applied, 'payableCents', v_payable, 'lines', v_lines
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.pos_second_authorization_request(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order_no TEXT := NULLIF(btrim(COALESCE(p_payload->>'orderNo', '')), '');
    v_requested_by TEXT := LEFT(btrim(COALESCE(p_payload->>'requestedBy', '')), 128);
    v_existing cbos.pos_second_authorization%ROWTYPE;
    v_id BIGINT;
BEGIN
    IF v_order_no IS NULL OR v_requested_by = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '二次授权申请参数不完整');
    END IF;
    SELECT * INTO v_existing FROM cbos.pos_second_authorization AS a
    WHERE a.tenant_id = p_tenant_id AND a.order_no = v_order_no;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_existing.id, 'status', v_existing.status, 'isIdempotent', true
        ));
    END IF;
    INSERT INTO cbos.pos_second_authorization (tenant_id, order_no, requested_by, payload_json)
    VALUES (p_tenant_id, v_order_no, v_requested_by, COALESCE(p_payload->'payload', '{}'::jsonb))
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'status', 0, 'isIdempotent', false));
END;
$$;

CREATE OR REPLACE FUNCTION public.pos_second_authorization_decide(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order_no TEXT := NULLIF(btrim(COALESCE(p_payload->>'orderNo', '')), '');
    v_approved BOOLEAN := COALESCE(NULLIF(p_payload->>'approved', '')::boolean, FALSE);
    v_authorized_by TEXT := LEFT(btrim(COALESCE(p_payload->>'authorizedBy', '')), 128);
    v_role TEXT := NULLIF(btrim(COALESCE(p_payload->>'authorizerRole', '')), '');
    v_row cbos.pos_second_authorization%ROWTYPE;
BEGIN
    IF v_order_no IS NULL OR v_authorized_by = '' OR v_role NOT IN ('tenant_owner', 'platform_admin') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '仅店主或平台管理员可授权');
    END IF;
    SELECT * INTO v_row FROM cbos.pos_second_authorization AS a
    WHERE a.tenant_id = p_tenant_id AND a.order_no = v_order_no FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '授权申请不存在');
    END IF;
    IF v_row.status <> 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '授权申请已处理');
    END IF;
    IF v_row.requested_by = v_authorized_by THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '申请人与授权人不得同账号');
    END IF;
    UPDATE cbos.pos_second_authorization AS a
       SET status = CASE WHEN v_approved THEN 1 ELSE 2 END,
           authorized_by = v_authorized_by, resolved_at = NOW()
     WHERE a.id = v_row.id AND a.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'orderNo', v_order_no, 'status', CASE WHEN v_approved THEN 1 ELSE 2 END
    ));
END;
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'pos_discount_policy_upsert(bigint, jsonb)',
        'pos_discount_policy_list(bigint)',
        'pos_checkout_preview(bigint, jsonb)',
        'pos_second_authorization_request(bigint, jsonb)',
        'pos_second_authorization_decide(bigint, jsonb)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
