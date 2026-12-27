-- ============================================================================
-- 0080_print_rpc：打印设备、模板、任务生成、回执与补打 RPC
-- 约定：任务按 (tenant_id, order_id, print_type) 幂等；内容快照在下单触发时生成，不随模板变更漂移；
--       回执与补打写 print_record 审计，补打不覆盖原任务幂等键。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.printer_config_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_store_id BIGINT := NULLIF(p_payload->>'storeId', '')::bigint;
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_protocol TEXT := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'protocol', '')), ''), 'TCP_9100');
    v_device_key TEXT := COALESCE(btrim(COALESCE(p_payload->>'deviceKey', '')), '');
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
    v_id BIGINT;
BEGIN
    IF v_store_id IS NULL OR v_name = '' OR v_protocol NOT IN ('TCP_9100', 'BLE')
       OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '打印设备参数不合法');
    END IF;
    INSERT INTO cbos.printer_config (tenant_id, store_id, name, protocol, device_key, status)
    VALUES (p_tenant_id, v_store_id, v_name, v_protocol, v_device_key, v_status)
    ON CONFLICT (tenant_id, store_id, name) DO UPDATE
        SET protocol = EXCLUDED.protocol, device_key = EXCLUDED.device_key,
            status = EXCLUDED.status, updated_at = NOW()
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'name', v_name));
END;
$$;

CREATE OR REPLACE FUNCTION public.printer_config_list(p_tenant_id bigint, p_store_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', p.id, 'storeId', p.store_id, 'name', p.name,
            'protocol', p.protocol, 'status', p.status
        ) ORDER BY p.id)
        FROM cbos.printer_config AS p
        WHERE p.tenant_id = p_tenant_id AND (p_store_id IS NULL OR p.store_id = p_store_id)
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.print_template_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_code TEXT := NULLIF(btrim(COALESCE(p_payload->>'code', '')), '');
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_type TEXT := NULLIF(btrim(COALESCE(p_payload->>'printType', '')), '');
    v_content TEXT := btrim(COALESCE(p_payload->>'content', ''));
    v_version INTEGER := NULLIF(p_payload->>'version', '')::integer;
    v_id BIGINT;
BEGIN
    IF v_code IS NULL OR v_code !~ '^[A-Za-z0-9_-]{2,32}$' OR v_name = '' OR v_content = ''
       OR v_type NOT IN ('RECEIPT', 'CUP_LABEL', 'MALL_ORDER') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '打印模板参数不合法');
    END IF;
    IF v_version IS NULL THEN
        SELECT COALESCE(MAX(version), 0) + 1 INTO v_version FROM cbos.print_template
        WHERE tenant_id = p_tenant_id AND code = v_code;
    END IF;
    IF v_version <= 0 OR v_version > 10000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模板版本不合法');
    END IF;
    INSERT INTO cbos.print_template (tenant_id, code, name, print_type, version, content)
    VALUES (p_tenant_id, v_code, v_name, v_type, v_version, v_content)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'code', v_code, 'version', v_version));
END;
$$;

CREATE OR REPLACE FUNCTION public.print_template_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', t.id, 'code', t.code, 'name', t.name, 'printType', t.print_type,
            'version', t.version, 'content', t.content, 'status', t.status
        ) ORDER BY t.code DESC, t.version DESC)
        FROM cbos.print_template AS t WHERE t.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.print_task_create(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order_id BIGINT := NULLIF(p_payload->>'orderId', '')::bigint;
    v_print_type TEXT := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'printType', '')), ''), 'RECEIPT');
    v_store_id BIGINT := NULLIF(p_payload->>'storeId', '')::bigint;
    v_order cbos.orders%ROWTYPE;
    v_printer_id BIGINT;
    v_template_id BIGINT;
    v_snapshot JSONB;
    v_lines JSONB;
    v_existing cbos.print_task%ROWTYPE;
    v_id BIGINT;
BEGIN
    IF v_order_id IS NULL OR v_print_type NOT IN ('RECEIPT', 'CUP_LABEL', 'MALL_ORDER') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '打印任务参数不合法');
    END IF;
    SELECT * INTO v_existing FROM cbos.print_task AS t
    WHERE t.tenant_id = p_tenant_id AND t.order_id = v_order_id AND t.print_type = v_print_type;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_existing.id, 'orderId', v_order_id, 'printType', v_print_type, 'isIdempotent', true
        ));
    END IF;
    SELECT * INTO v_order FROM cbos.orders AS o
    WHERE o.id = v_order_id AND o.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '订单不存在');
    END IF;
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'spuTitle', i.spu_title, 'skuName', i.sku_name, 'priceCents', i.price_cents,
        'quantity', i.quantity, 'totalCents', i.total_cents
    ) ORDER BY i.id), '[]'::jsonb) INTO v_lines
    FROM cbos.order_items AS i WHERE i.tenant_id = p_tenant_id AND i.order_id = v_order_id;
    v_snapshot := jsonb_build_object(
        'orderNo', v_order.order_no, 'channel', v_order.channel,
        'goodsAmountCents', v_order.goods_amount_cents, 'freightFeeCents', v_order.freight_fee_cents,
        'totalAmountCents', v_order.total_amount_cents, 'lines', v_lines,
        'receiverName', CASE WHEN v_print_type = 'MALL_ORDER' THEN v_order.receiver_name ELSE '' END,
        'receiverPhone', CASE WHEN v_print_type = 'MALL_ORDER' THEN v_order.receiver_phone ELSE '' END,
        'receiverAddr', CASE WHEN v_print_type = 'MALL_ORDER' THEN v_order.receiver_addr ELSE '' END
    );
    SELECT p.id INTO v_printer_id FROM cbos.printer_config AS p
    WHERE p.tenant_id = p_tenant_id AND p.status = 1
      AND (v_store_id IS NULL OR p.store_id = COALESCE(v_store_id, v_order.store_id))
    ORDER BY p.id LIMIT 1;
    SELECT t.id INTO v_template_id FROM cbos.print_template AS t
    WHERE t.tenant_id = p_tenant_id AND t.print_type = v_print_type AND t.status = 1
    ORDER BY t.version DESC, t.id DESC LIMIT 1;
    INSERT INTO cbos.print_task (tenant_id, order_id, print_type, printer_id, template_id, content_snapshot)
    VALUES (p_tenant_id, v_order_id, v_print_type, v_printer_id, v_template_id, v_snapshot)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'orderId', v_order_id, 'printType', v_print_type, 'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.print_task_pending(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', t.id, 'orderId', t.order_id, 'printType', t.print_type,
            'contentSnapshot', t.content_snapshot,
            'protocol', p.protocol, 'deviceKey', p.device_key, 'retryCount', t.retry_count
        ) ORDER BY t.id ASC)
        FROM (
            SELECT * FROM cbos.print_task WHERE tenant_id = p_tenant_id AND status = 0
            ORDER BY id ASC LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100)
        ) AS t LEFT JOIN cbos.printer_config AS p
          ON p.id = t.printer_id AND p.tenant_id = t.tenant_id
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.print_task_report(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_task_id BIGINT := NULLIF(p_payload->>'taskId', '')::bigint;
    v_success BOOLEAN := COALESCE(NULLIF(p_payload->>'success', '')::boolean, FALSE);
    v_result TEXT := LEFT(btrim(COALESCE(p_payload->>'deviceResult', '')), 256);
    v_operator TEXT := LEFT(btrim(COALESCE(p_payload->>'operator', '')), 128);
    v_task cbos.print_task%ROWTYPE;
BEGIN
    IF v_task_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '任务标识不合法');
    END IF;
    SELECT * INTO v_task FROM cbos.print_task AS t
    WHERE t.id = v_task_id AND t.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '打印任务不存在');
    END IF;
    INSERT INTO cbos.print_task_record (tenant_id, task_id, printer_id, status, device_result, operator, is_reprint)
    VALUES (p_tenant_id, v_task_id, v_task.printer_id, CASE WHEN v_success THEN 1 ELSE 2 END,
            v_result, v_operator, FALSE);
    UPDATE cbos.print_task AS t
       SET status = CASE WHEN v_success THEN 1 ELSE 0 END,
           retry_count = CASE WHEN v_success THEN t.retry_count ELSE t.retry_count + 1 END,
           updated_at = NOW()
     WHERE t.id = v_task_id AND t.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'taskId', v_task_id, 'status', CASE WHEN v_success THEN 1 ELSE 0 END
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.print_task_reprint(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_task_id BIGINT := NULLIF(p_payload->>'taskId', '')::bigint;
    v_operator TEXT := LEFT(btrim(COALESCE(p_payload->>'operator', '')), 128);
    v_task cbos.print_task%ROWTYPE;
    v_printer RECORD;
BEGIN
    IF v_task_id IS NULL OR v_operator = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '补打参数不合法');
    END IF;
    SELECT * INTO v_task FROM cbos.print_task AS t
    WHERE t.id = v_task_id AND t.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '打印任务不存在');
    END IF;
    SELECT p.protocol, p.device_key INTO v_printer FROM cbos.printer_config AS p
    WHERE p.id = v_task.printer_id AND p.tenant_id = p_tenant_id;
    INSERT INTO cbos.print_task_record (tenant_id, task_id, printer_id, status, device_result, operator, is_reprint)
    VALUES (p_tenant_id, v_task_id, v_task.printer_id, 1, 'REPRINT', v_operator, TRUE);
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'taskId', v_task_id, 'contentSnapshot', v_task.content_snapshot,
        'protocol', v_printer.protocol, 'deviceKey', v_printer.device_key, 'isReprint', true
    ));
END;
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'printer_config_upsert(bigint, jsonb)',
        'printer_config_list(bigint, bigint)',
        'print_template_upsert(bigint, jsonb)',
        'print_template_list(bigint)',
        'print_task_create(bigint, jsonb)',
        'print_task_pending(bigint, integer)',
        'print_task_report(bigint, jsonb)',
        'print_task_reprint(bigint, jsonb)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
