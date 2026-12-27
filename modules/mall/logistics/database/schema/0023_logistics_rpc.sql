-- ============================================================================
-- 0023_logistics_rpc：物流账号、运单与面单打印记录 RPC
-- 复用约定：云函数经 RdbService.rpc 调用；p_tenant_id 由服务端身份推导，禁止客户端传入。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；
--       账号列表仅返回脱敏账号并永不回显 encrypted_credential；回调反查仅返回归属租户与运单号。
-- 约束：运单状态机仅允许定义内流转，重复同状态幂等返回；面单尺寸白名单 76x130/100x150/A4。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.logistics_account_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_provider text := btrim(COALESCE(v_payload->>'provider', ''));
    v_courier text := LEFT(btrim(COALESCE(v_payload->>'courierCode', '')), 64);
    v_account text := btrim(COALESCE(v_payload->>'accountNo', ''));
    v_credential text := btrim(COALESCE(v_payload->>'encryptedCredential', ''));
    v_status_raw text := COALESCE(v_payload->>'status', '1');
    v_status smallint;
    v_id bigint;
BEGIN
    IF v_provider NOT IN ('WECHAT_EXPRESS', 'WECHAT_FLASH') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PROVIDER', 'message', '物流服务商不合法');
    END IF;
    IF v_account = '' OR char_length(v_account) > 128 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ACCOUNT', 'message', '物流账号不合法');
    END IF;
    IF v_credential = '' OR char_length(v_credential) > 4096 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_CREDENTIAL', 'message', '物流凭证密文不合法');
    END IF;
    IF v_status_raw NOT IN ('0', '1') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATUS', 'message', '账号状态不合法');
    END IF;
    v_status := v_status_raw::smallint;
    INSERT INTO cbos.logistics_account
        (tenant_id, provider, courier_code, account_no, encrypted_credential, status)
    VALUES (p_tenant_id, v_provider, v_courier, v_account, v_credential, v_status)
    ON CONFLICT (tenant_id, provider, courier_code, account_no) DO UPDATE SET
        encrypted_credential = EXCLUDED.encrypted_credential,
        status = EXCLUDED.status,
        updated_at = NOW()
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'provider', v_provider, 'courierCode', v_courier,
        'accountNoMasked', '****' || right(v_account, 4), 'status', v_status
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.logistics_account_list(p_tenant_id bigint, p_provider text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE(jsonb_agg(jsonb_build_object(
        'id', a.id, 'provider', a.provider, 'courierCode', a.courier_code,
        'accountNoMasked', '****' || right(a.account_no, 4), 'status', a.status,
        'updatedAt', to_char(a.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY a.id), '[]'::jsonb))
    FROM cbos.logistics_account AS a
    WHERE a.tenant_id = p_tenant_id
      AND (NULLIF(btrim(COALESCE(p_provider, '')), '') IS NULL OR a.provider = p_provider)
$$;

CREATE OR REPLACE FUNCTION public.logistics_account_unbind(p_tenant_id bigint, p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id bigint;
BEGIN
    IF p_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '账号 ID 不合法');
    END IF;
    UPDATE cbos.logistics_account AS a
    SET status = 0, updated_at = NOW()
    WHERE a.tenant_id = p_tenant_id AND a.id = p_id
    RETURNING a.id INTO v_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '物流账号不存在');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'status', 0));
END;
$$;

CREATE OR REPLACE FUNCTION public.logistics_delivery_create(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_order_id bigint := NULLIF(v_payload->>'orderId', '')::bigint;
    v_store_id bigint;
    v_type text := COALESCE(NULLIF(btrim(COALESCE(v_payload->>'fulfillmentType', '')), ''), 'EXPRESS');
    v_provider text := btrim(COALESCE(v_payload->>'provider', ''));
    v_waybill text := LEFT(NULLIF(btrim(COALESCE(v_payload->>'waybillNo', '')), ''), 96);
    v_flash text := LEFT(NULLIF(btrim(COALESCE(v_payload->>'flashOrderNo', '')), ''), 128);
    v_courier text := LEFT(NULLIF(btrim(COALESCE(v_payload->>'courierCode', '')), ''), 64);
    v_status text := NULLIF(btrim(COALESCE(v_payload->>'status', '')), '');
    v_id bigint;
BEGIN
    IF v_order_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单 ID 不合法');
    END IF;
    SELECT o.store_id INTO v_store_id FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.id = v_order_id LIMIT 1;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ORDER_NOT_FOUND', 'message', '订单不存在');
    END IF;
    IF v_type NOT IN ('EXPRESS', 'INSTANT', 'PICKUP', 'DINE_IN') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TYPE', 'message', '履约方式不合法');
    END IF;
    IF v_provider NOT IN ('WECHAT_EXPRESS', 'WECHAT_FLASH') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PROVIDER', 'message', '物流服务商不合法');
    END IF;
    IF v_status IS NULL THEN
        v_status := CASE WHEN v_provider = 'WECHAT_FLASH' THEN 'PRE_ORDER' ELSE 'CREATED' END;
    END IF;
    IF (v_provider = 'WECHAT_EXPRESS' AND v_status <> 'CREATED')
       OR (v_provider = 'WECHAT_FLASH' AND v_status <> 'PRE_ORDER') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATUS', 'message', '初始运单状态不合法');
    END IF;
    IF v_provider = 'WECHAT_EXPRESS' AND v_waybill IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '快递运单号不能为空');
    END IF;
    IF v_provider = 'WECHAT_FLASH' AND v_flash IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '配送单号不能为空');
    END IF;
    IF v_waybill IS NOT NULL AND EXISTS (
        SELECT 1 FROM cbos.delivery AS d WHERE d.tenant_id = p_tenant_id AND d.waybill_no = v_waybill
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'DUPLICATE_WAYBILL', 'message', '运单号已存在');
    END IF;
    IF v_flash IS NOT NULL AND EXISTS (
        SELECT 1 FROM cbos.delivery AS d WHERE d.tenant_id = p_tenant_id AND d.flash_order_no = v_flash
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'DUPLICATE_FLASH_ORDER', 'message', '配送单号已存在');
    END IF;
    INSERT INTO cbos.delivery
        (tenant_id, order_id, store_id, fulfillment_type, provider, waybill_no, flash_order_no, courier_code, status)
    VALUES
        (p_tenant_id, v_order_id, v_store_id, v_type, v_provider, v_waybill, v_flash, v_courier, v_status)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'deliveryId', v_id, 'orderId', v_order_id, 'provider', v_provider,
        'fulfillmentType', v_type, 'waybillNo', v_waybill, 'flashOrderNo', v_flash, 'status', v_status
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.logistics_delivery_get(p_tenant_id bigint, p_delivery_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', d.id, 'orderId', d.order_id, 'storeId', d.store_id,
        'fulfillmentType', d.fulfillment_type, 'provider', d.provider,
        'waybillNo', d.waybill_no, 'flashOrderNo', d.flash_order_no,
        'courierCode', d.courier_code, 'status', d.status, 'tracking', d.tracking_json,
        'createdAt', to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(d.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )
    FROM cbos.delivery AS d
    WHERE d.tenant_id = p_tenant_id AND d.id = p_delivery_id
    LIMIT 1
$$;

-- 回调反查：按运单号/配送单号跨租户定位归属（仅供回调验签通过后调用，不返回收货信息）
CREATE OR REPLACE FUNCTION public.logistics_delivery_resolve(p_waybill_no text, p_flash_order_no text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_waybill text := NULLIF(btrim(COALESCE(p_waybill_no, '')), '');
    v_flash text := NULLIF(btrim(COALESCE(p_flash_order_no, '')), '');
BEGIN
    IF v_waybill IS NULL AND v_flash IS NULL THEN
        RETURN NULL;
    END IF;
    RETURN (
        SELECT jsonb_build_object(
            'id', d.id, 'tenantId', d.tenant_id, 'orderId', d.order_id, 'provider', d.provider,
            'status', d.status, 'waybillNo', d.waybill_no, 'flashOrderNo', d.flash_order_no
        )
        FROM cbos.delivery AS d
        WHERE (v_waybill IS NOT NULL AND d.waybill_no = v_waybill)
           OR (v_flash IS NOT NULL AND d.flash_order_no = v_flash)
        LIMIT 1
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.logistics_delivery_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_page integer := GREATEST(COALESCE(NULLIF(p_query->>'page', '')::integer, 1), 1);
    v_page_size integer := LEAST(GREATEST(COALESCE(NULLIF(p_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset integer := (v_page - 1) * v_page_size;
    v_order_id bigint := NULLIF(p_query->>'orderId', '')::bigint;
    v_status text := NULLIF(p_query->>'status', '');
    v_provider text := NULLIF(p_query->>'provider', '');
    v_keyword text := btrim(COALESCE(p_query->>'keyword', ''));
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT d.* FROM cbos.delivery AS d
        WHERE d.tenant_id = p_tenant_id
          AND (v_order_id IS NULL OR d.order_id = v_order_id)
          AND (v_status IS NULL OR d.status = v_status)
          AND (v_provider IS NULL OR d.provider = v_provider)
          AND (v_keyword = ''
               OR position(lower(v_keyword) IN lower(COALESCE(d.waybill_no, ''))) > 0
               OR position(lower(v_keyword) IN lower(COALESCE(d.flash_order_no, ''))) > 0)
    ), paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id', d.id, 'orderId', d.order_id, 'storeId', d.store_id,
            'fulfillmentType', d.fulfillment_type, 'provider', d.provider,
            'waybillNo', d.waybill_no, 'flashOrderNo', d.flash_order_no,
            'courierCode', d.courier_code, 'status', d.status,
            'createdAt', to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'updatedAt', to_char(d.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY d.created_at DESC, d.id DESC) FROM paged AS d), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.logistics_delivery_transition(
    p_tenant_id bigint,
    p_delivery_id bigint,
    p_status text,
    p_tracking jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_status text := btrim(COALESCE(p_status, ''));
    v_row cbos.delivery%ROWTYPE;
    v_allowed boolean := FALSE;
BEGIN
    IF p_delivery_id IS NULL OR v_status = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '运单 ID 或状态不合法');
    END IF;
    SELECT * INTO v_row FROM cbos.delivery AS d
    WHERE d.tenant_id = p_tenant_id AND d.id = p_delivery_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '运单不存在');
    END IF;
    IF v_row.status = v_status THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_row.id, 'status', v_row.status, 'isIdempotent', true
        ));
    END IF;
    IF v_row.provider = 'WECHAT_EXPRESS' THEN
        v_allowed := (v_row.status = 'CREATED' AND v_status IN ('PRINTED', 'CANCELLED'))
            OR (v_row.status = 'PRINTED' AND v_status IN ('PICKED', 'CANCELLED'))
            OR (v_row.status = 'PICKED' AND v_status IN ('IN_TRANSIT', 'CANCELLED'))
            OR (v_row.status = 'IN_TRANSIT' AND v_status = 'DELIVERED')
            OR (v_row.status = 'CANCELLED' AND v_status = 'REORDERED');
    ELSE
        v_allowed := (v_row.status = 'PRE_ORDER' AND v_status IN ('WAITING_ACCEPT', 'CANCELLED'))
            OR (v_row.status = 'WAITING_ACCEPT' AND v_status IN ('ACCEPTED', 'CANCELLED', 'EXCEPTION'))
            OR (v_row.status = 'ACCEPTED' AND v_status IN ('PICKED', 'CANCELLED', 'EXCEPTION'))
            OR (v_row.status = 'PICKED' AND v_status IN ('DELIVERING', 'EXCEPTION'))
            OR (v_row.status = 'DELIVERING' AND v_status IN ('FINISHED', 'EXCEPTION'))
            OR (v_row.status = 'EXCEPTION' AND v_status IN ('RETURN_CONFIRMED', 'REORDERED'))
            OR (v_row.status = 'CANCELLED' AND v_status = 'REORDERED');
    END IF;
    IF NOT v_allowed THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '不允许的运单状态流转');
    END IF;
    UPDATE cbos.delivery AS d
    SET status = v_status,
        tracking_json = COALESCE(p_tracking, d.tracking_json),
        updated_at = NOW()
    WHERE d.tenant_id = p_tenant_id AND d.id = p_delivery_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', p_delivery_id, 'status', v_status, 'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.logistics_print_record_create(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_waybill text := LEFT(btrim(COALESCE(v_payload->>'waybillNo', '')), 96);
    v_size text := btrim(COALESCE(v_payload->>'printSize', ''));
    v_template text := LEFT(btrim(COALESCE(v_payload->>'printTemplate', '')), 64);
    v_operator text := LEFT(NULLIF(btrim(COALESCE(v_payload->>'operatorId', '')), ''), 128);
    v_batch text := LEFT(NULLIF(btrim(COALESCE(v_payload->>'batchId', '')), ''), 64);
    v_status text := COALESCE(NULLIF(btrim(COALESCE(v_payload->>'status', '')), ''), 'SUCCESS');
    v_id bigint;
    v_now timestamptz := NOW();
BEGIN
    IF v_waybill = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '运单号不能为空');
    END IF;
    IF v_size NOT IN ('76x130', '100x150', 'A4') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PRINT_SIZE', 'message', '打印尺寸不在白名单');
    END IF;
    IF v_status NOT IN ('SUCCESS', 'FAILED') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATUS', 'message', '打印状态不合法');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.delivery AS d
        WHERE d.tenant_id = p_tenant_id AND d.waybill_no = v_waybill
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '运单不存在');
    END IF;
    INSERT INTO cbos.print_record
        (tenant_id, waybill_no, print_size, print_template, operator_id, status, printed_at, batch_id)
    VALUES (p_tenant_id, v_waybill, v_size, v_template, v_operator, v_status, v_now, v_batch)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'waybillNo', v_waybill, 'printSize', v_size, 'printTemplate', v_template,
        'status', v_status, 'batchId', v_batch,
        'printedAt', to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.logistics_print_records(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_page integer := GREATEST(COALESCE(NULLIF(p_query->>'page', '')::integer, 1), 1);
    v_page_size integer := LEAST(GREATEST(COALESCE(NULLIF(p_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset integer := (v_page - 1) * v_page_size;
    v_waybill text := NULLIF(btrim(COALESCE(p_query->>'waybillNo', '')), '');
    v_status text := NULLIF(p_query->>'status', '');
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT r.* FROM cbos.print_record AS r
        WHERE r.tenant_id = p_tenant_id
          AND (v_waybill IS NULL OR r.waybill_no = v_waybill)
          AND (v_status IS NULL OR r.status = v_status)
    ), paged AS (
        SELECT * FROM filtered ORDER BY printed_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id', r.id, 'waybillNo', r.waybill_no, 'printSize', r.print_size,
            'printTemplate', r.print_template, 'operatorId', r.operator_id,
            'status', r.status, 'batchId', r.batch_id,
            'printedAt', to_char(r.printed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY r.printed_at DESC, r.id DESC) FROM paged AS r), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
REVOKE ALL ON FUNCTION public.logistics_account_upsert (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.logistics_account_list (bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.logistics_account_unbind (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.logistics_delivery_create (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.logistics_delivery_get (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.logistics_delivery_resolve (text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.logistics_delivery_list (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.logistics_delivery_transition (bigint, bigint, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.logistics_print_record_create (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.logistics_print_records (bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.logistics_account_upsert (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.logistics_account_list (bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.logistics_account_unbind (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.logistics_delivery_create (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.logistics_delivery_get (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.logistics_delivery_resolve (text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.logistics_delivery_list (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.logistics_delivery_transition (bigint, bigint, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.logistics_print_record_create (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.logistics_print_records (bigint, jsonb) TO service_role;
