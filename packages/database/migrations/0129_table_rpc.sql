-- ============================================================================
-- 0078_table_rpc：桌台开台、加菜、合单、清台与预约 RPC
-- 约定：桌台订单复用 orders(channel='POS') 七态与支付底座；加菜服务端重算价格并扣减库存；
--       合单迁移明细并关闭子订单，清台仅允许已完成/已付款/已取消的主订单。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.store_table_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_store_id BIGINT := NULLIF(p_payload->>'storeId', '')::bigint;
    v_code TEXT := NULLIF(btrim(COALESCE(p_payload->>'code', '')), '');
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_seats INTEGER := COALESCE(NULLIF(p_payload->>'seats', '')::integer, 2);
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 0);
BEGIN
    IF v_store_id IS NULL OR v_code IS NULL OR v_code !~ '^[A-Za-z0-9_-]{2,32}$'
       OR v_name = '' OR v_seats <= 0 OR v_seats > 100 OR v_status NOT IN (0, 1, 2) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '桌台参数不合法');
    END IF;
    IF v_id IS NOT NULL THEN
        UPDATE cbos.store_table AS t
           SET name = v_name, seats = v_seats, status = v_status, updated_at = NOW()
         WHERE t.id = v_id AND t.tenant_id = p_tenant_id AND t.store_id = v_store_id;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '桌台不存在');
        END IF;
    ELSE
        INSERT INTO cbos.store_table (tenant_id, store_id, code, name, seats, status)
        VALUES (p_tenant_id, v_store_id, v_code, v_name, v_seats, v_status)
        RETURNING id INTO v_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'code', v_code));
END;
$$;

CREATE OR REPLACE FUNCTION public.store_table_list(p_tenant_id bigint, p_store_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', t.id, 'storeId', t.store_id, 'code', t.code, 'name', t.name,
            'seats', t.seats, 'status', t.status, 'mainOrderId', t.main_order_id
        ) ORDER BY t.code)
        FROM cbos.store_table AS t
        WHERE t.tenant_id = p_tenant_id AND (p_store_id IS NULL OR t.store_id = p_store_id)
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.table_order_open(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_table_id BIGINT := NULLIF(p_payload->>'tableId', '')::bigint;
    v_order_no TEXT := NULLIF(btrim(COALESCE(p_payload->>'orderNo', '')), '');
    v_reserve_slot TEXT := NULLIF(btrim(COALESCE(p_payload->>'reserveSlot', '')), '');
    v_main_order_id BIGINT := NULLIF(p_payload->>'mainOrderId', '')::bigint;
    v_table cbos.store_table%ROWTYPE;
    v_existing cbos.orders%ROWTYPE;
    v_order_id BIGINT;
BEGIN
    IF v_table_id IS NULL OR v_order_no IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '开台参数不完整');
    END IF;
    SELECT * INTO v_table FROM cbos.store_table AS t
    WHERE t.id = v_table_id AND t.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '桌台不存在');
    END IF;
    SELECT * INTO v_existing FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.order_no = v_order_no;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('orderId', v_existing.id, 'isIdempotent', true));
    END IF;
    IF v_table.status <> 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '桌台已被占用');
    END IF;
    INSERT INTO cbos.orders
        (tenant_id, store_id, order_no, channel, status, table_id, main_order_id, reserve_slot,
         receiver_name, receiver_phone, receiver_addr)
    VALUES (p_tenant_id, v_table.store_id, v_order_no, 'POS', 1,
            v_table_id, v_main_order_id, v_reserve_slot, '', '', '')
    RETURNING id INTO v_order_id;
    UPDATE cbos.store_table AS t
       SET status = 1, main_order_id = COALESCE(v_main_order_id, v_order_id), updated_at = NOW()
     WHERE t.id = v_table_id AND t.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('orderId', v_order_id, 'isIdempotent', false));
END;
$$;

CREATE OR REPLACE FUNCTION public.table_order_add_items(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order_id BIGINT := NULLIF(p_payload->>'orderId', '')::bigint;
    v_items JSONB := p_payload->'items';
    v_item JSONB;
    v_sku jsonb;
    v_deduct jsonb;
    v_price BIGINT;
    v_qty INTEGER;
    v_order cbos.orders%ROWTYPE;
    v_line_total BIGINT := 0;
BEGIN
    IF v_order_id IS NULL OR v_items IS NULL OR jsonb_typeof(v_items) <> 'array'
       OR jsonb_array_length(v_items) = 0 OR jsonb_array_length(v_items) > 50 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '加菜参数不合法');
    END IF;
    SELECT * INTO v_order FROM cbos.orders AS o
    WHERE o.id = v_order_id AND o.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND OR v_order.channel <> 'POS' OR v_order.status <> 1 OR v_order.table_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '仅待付款的桌台订单可加菜');
    END IF;
    FOR v_item IN SELECT value FROM jsonb_array_elements(v_items) LOOP
        v_qty := COALESCE(NULLIF(v_item->>'quantity', '')::integer, 0);
        v_sku := public.product_sku_resolve_for_order(p_tenant_id, NULLIF(v_item->>'skuId', '')::bigint);
        IF v_sku IS NULL OR v_qty <= 0 OR v_qty > 999
           OR (v_sku->>'skuStatus')::integer <> 1 OR (v_sku->>'spuStatus')::integer <> 1 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '加菜商品或数量不合法');
        END IF;
        v_price := (v_sku->>'priceCents')::bigint;
        INSERT INTO cbos.order_items
            (tenant_id, order_id, spu_id, sku_id, spu_title, sku_name, price_cents, quantity, total_cents)
        VALUES (p_tenant_id, v_order_id, (v_sku->>'spuId')::bigint, (v_sku->>'id')::bigint,
                v_sku->>'title', v_sku->>'specName', v_price, v_qty, v_price * v_qty);
        v_line_total := v_line_total + v_price * v_qty;
        v_deduct := public.inventory_stock_deduct(
            p_tenant_id, v_order.store_id, (v_sku->>'id')::bigint, v_qty,
            'TABLE:' || v_order.order_no || ':' || (v_sku->>'id')::text, 'system'
        );
        IF v_deduct->>'ok' <> 'true' THEN
            RETURN jsonb_build_object('ok', false, 'code', COALESCE(v_deduct->>'code', 'VALIDATION'),
                'message', COALESCE(v_deduct->>'message', '库存扣减失败'));
        END IF;
    END LOOP;
    UPDATE cbos.orders AS o
       SET goods_amount_cents = o.goods_amount_cents + v_line_total,
           total_amount_cents = o.total_amount_cents + v_line_total, updated_at = NOW()
     WHERE o.id = v_order_id AND o.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('orderId', v_order_id, 'addedCents', v_line_total));
END;
$$;

CREATE OR REPLACE FUNCTION public.table_order_merge(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_main_id BIGINT := NULLIF(p_payload->>'mainOrderId', '')::bigint;
    v_child_id BIGINT := NULLIF(p_payload->>'childOrderId', '')::bigint;
    v_main cbos.orders%ROWTYPE;
    v_child cbos.orders%ROWTYPE;
    v_amount BIGINT := 0;
BEGIN
    IF v_main_id IS NULL OR v_child_id IS NULL OR v_main_id = v_child_id THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '合单参数不合法');
    END IF;
    SELECT * INTO v_main FROM cbos.orders WHERE id = v_main_id AND tenant_id = p_tenant_id FOR UPDATE;
    SELECT * INTO v_child FROM cbos.orders WHERE id = v_child_id AND tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND OR v_main.status <> 1 OR v_child.status <> 1
       OR v_main.table_id IS DISTINCT FROM v_child.table_id THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '仅同桌台待付款订单可合单');
    END IF;
    SELECT COALESCE(SUM(total_cents), 0) INTO v_amount FROM cbos.order_items
    WHERE tenant_id = p_tenant_id AND order_id = v_child_id;
    UPDATE cbos.order_items AS i SET order_id = v_main_id
    WHERE i.tenant_id = p_tenant_id AND i.order_id = v_child_id;
    UPDATE cbos.orders AS o
       SET goods_amount_cents = o.goods_amount_cents + v_amount,
           total_amount_cents = o.total_amount_cents + v_amount, updated_at = NOW()
     WHERE o.id = v_main_id AND o.tenant_id = p_tenant_id;
    UPDATE cbos.orders AS o
       SET status = 7, main_order_id = v_main_id, updated_at = NOW()
     WHERE o.id = v_child_id AND o.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('mainOrderId', v_main_id, 'mergedCents', v_amount));
END;
$$;

CREATE OR REPLACE FUNCTION public.table_clear(p_tenant_id bigint, p_table_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_table cbos.store_table%ROWTYPE;
    v_order_status SMALLINT;
BEGIN
    SELECT * INTO v_table FROM cbos.store_table AS t
    WHERE t.id = p_table_id AND t.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '桌台不存在');
    END IF;
    IF v_table.main_order_id IS NOT NULL THEN
        SELECT status INTO v_order_status FROM cbos.orders
        WHERE id = v_table.main_order_id AND tenant_id = p_tenant_id;
        IF v_order_status IS NULL OR v_order_status IN (1, 5) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '主订单未结算，不可清台');
        END IF;
    END IF;
    UPDATE cbos.store_table AS t
       SET status = 0, main_order_id = NULL, updated_at = NOW()
     WHERE t.id = p_table_id AND t.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('tableId', p_table_id, 'status', 0));
END;
$$;

CREATE OR REPLACE FUNCTION public.table_reservation_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_table_id BIGINT := NULLIF(p_payload->>'tableId', '')::bigint;
    v_customer_id BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_reserve_at TIMESTAMPTZ := NULLIF(p_payload->>'reserveAt', '')::timestamptz;
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 0);
    v_table cbos.store_table%ROWTYPE;
    v_id BIGINT;
BEGIN
    IF v_table_id IS NULL OR v_reserve_at IS NULL OR v_status NOT IN (0, 1, 2) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '预约参数不合法');
    END IF;
    SELECT * INTO v_table FROM cbos.store_table AS t WHERE t.id = v_table_id AND t.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '桌台不存在');
    END IF;
    INSERT INTO cbos.table_reservation (tenant_id, store_id, table_id, customer_id, reserve_at, status)
    VALUES (p_tenant_id, v_table.store_id, v_table_id, v_customer_id, v_reserve_at, v_status)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'reserveAt', v_reserve_at));
END;
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'store_table_upsert(bigint, jsonb)',
        'store_table_list(bigint, bigint)',
        'table_order_open(bigint, jsonb)',
        'table_order_add_items(bigint, jsonb)',
        'table_order_merge(bigint, jsonb)',
        'table_clear(bigint, bigint)',
        'table_reservation_upsert(bigint, jsonb)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
