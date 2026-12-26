-- ============================================================================
-- 0065_collection_quote_rpc：收款接龙与专属报价 RPC
-- 约定：接龙支付成功服务端生成 orders(channel='COLLECTION') 并汇总进度，参与与支付成功均幂等；
--       专属报价按场景码与顾客归属返回报价行与优惠策略，不继承客户专属价以外的商城可见性。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.collection_activity_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_title TEXT := btrim(COALESCE(p_payload->>'title', ''));
    v_target BIGINT := COALESCE(NULLIF(p_payload->>'targetAmountCents', '')::bigint, 0);
    v_start TIMESTAMPTZ := NULLIF(p_payload->>'startAt', '')::timestamptz;
    v_end TIMESTAMPTZ := NULLIF(p_payload->>'endAt', '')::timestamptz;
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 0);
BEGIN
    IF v_title = '' OR char_length(v_title) > 128 OR v_target < 0 OR v_start IS NULL OR v_end IS NULL
       OR v_start >= v_end OR v_status NOT IN (0, 1, 2) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '接龙活动参数不合法');
    END IF;
    IF v_id IS NOT NULL THEN
        UPDATE cbos.collection_activity AS a
           SET title = v_title, description = btrim(COALESCE(p_payload->>'description', '')),
               target_amount_cents = v_target, status = v_status, start_at = v_start, end_at = v_end, updated_at = NOW()
         WHERE a.id = v_id AND a.tenant_id = p_tenant_id;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '接龙活动不存在');
        END IF;
    ELSE
        INSERT INTO cbos.collection_activity
            (tenant_id, title, description, target_amount_cents, status, start_at, end_at)
        VALUES (p_tenant_id, v_title, btrim(COALESCE(p_payload->>'description', '')), v_target, v_status, v_start, v_end)
        RETURNING id INTO v_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'title', v_title));
END;
$$;

CREATE OR REPLACE FUNCTION public.collection_activity_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', a.id, 'title', a.title, 'description', a.description,
            'targetAmountCents', a.target_amount_cents, 'collectedCents', a.collected_cents,
            'status', a.status,
            'startAt', to_char(a.start_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'endAt', to_char(a.end_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY a.id DESC)
        FROM cbos.collection_activity AS a WHERE a.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.collection_participant_apply(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_activity_id BIGINT := NULLIF(p_payload->>'activityId', '')::bigint;
    v_customer_id BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_amount BIGINT := NULLIF(p_payload->>'amountCents', '')::bigint;
    v_activity cbos.collection_activity%ROWTYPE;
    v_existing cbos.collection_participant%ROWTYPE;
    v_id BIGINT;
BEGIN
    IF v_activity_id IS NULL OR v_customer_id IS NULL OR v_amount IS NULL OR v_amount <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '接龙参与参数不合法');
    END IF;
    SELECT * INTO v_activity FROM cbos.collection_activity AS a
    WHERE a.id = v_activity_id AND a.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND OR v_activity.status <> 0 OR NOW() < v_activity.start_at OR NOW() > v_activity.end_at THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACTIVITY_NOT_ACTIVE', 'message', '接龙活动未进行中');
    END IF;
    SELECT * INTO v_existing FROM cbos.collection_participant AS p
    WHERE p.tenant_id = p_tenant_id AND p.activity_id = v_activity_id AND p.customer_id = v_customer_id;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_existing.id, 'status', v_existing.status, 'isIdempotent', true
        ));
    END IF;
    INSERT INTO cbos.collection_participant (tenant_id, activity_id, customer_id, amount_cents, status)
    VALUES (p_tenant_id, v_activity_id, v_customer_id, v_amount, 0)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'status', 0, 'isIdempotent', false
    ));
END;
$$;

-- 支付成功：生成 COLLECTION 渠道订单并汇总接龙金额，重复回调幂等
CREATE OR REPLACE FUNCTION public.collection_payment_success(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_participant_id BIGINT := NULLIF(p_payload->>'participantId', '')::bigint;
    v_payment_id BIGINT := NULLIF(p_payload->>'paymentId', '')::bigint;
    v_order_no TEXT := NULLIF(btrim(COALESCE(p_payload->>'orderNo', '')), '');
    v_row cbos.collection_participant%ROWTYPE;
    v_order_id BIGINT;
BEGIN
    IF v_participant_id IS NULL OR v_payment_id IS NULL OR v_order_no IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '支付成功参数不完整');
    END IF;
    SELECT * INTO v_row FROM cbos.collection_participant AS p
    WHERE p.id = v_participant_id AND p.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '接龙参与记录不存在');
    END IF;
    IF v_row.status = 1 THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'orderId', v_row.order_id, 'status', 1, 'isIdempotent', true
        ));
    END IF;
    IF v_row.status <> 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '参与记录状态不允许支付');
    END IF;
    INSERT INTO cbos.orders
        (tenant_id, order_no, channel, customer_id, status, total_amount_cents, paid_amount_cents,
         receiver_name, receiver_phone, receiver_addr)
    VALUES (p_tenant_id, v_order_no, 'COLLECTION', v_row.customer_id, 2,
            v_row.amount_cents, v_row.amount_cents, '', '', '')
    RETURNING id INTO v_order_id;
    UPDATE cbos.collection_participant AS p
       SET status = 1, payment_id = v_payment_id, order_id = v_order_id, updated_at = NOW()
     WHERE p.id = v_row.id AND p.tenant_id = p_tenant_id;
    UPDATE cbos.collection_activity AS a
       SET collected_cents = a.collected_cents + v_row.amount_cents, updated_at = NOW()
     WHERE a.id = v_row.activity_id AND a.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'orderId', v_order_id, 'status', 1, 'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.collection_participant_refund(p_tenant_id bigint, p_participant_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_row cbos.collection_participant%ROWTYPE;
BEGIN
    SELECT * INTO v_row FROM cbos.collection_participant AS p
    WHERE p.id = p_participant_id AND p.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '参与记录不存在');
    END IF;
    IF v_row.status = 2 THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('status', 2, 'isIdempotent', true));
    END IF;
    IF v_row.status <> 1 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '参与记录未支付，不可退款');
    END IF;
    UPDATE cbos.collection_participant AS p SET status = 2, updated_at = NOW()
    WHERE p.id = v_row.id AND p.tenant_id = p_tenant_id;
    UPDATE cbos.collection_activity AS a
       SET collected_cents = GREATEST(a.collected_cents - v_row.amount_cents, 0), updated_at = NOW()
     WHERE a.id = v_row.activity_id AND a.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('status', 2, 'isIdempotent', false));
END;
$$;

CREATE OR REPLACE FUNCTION public.customer_quote_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_scene TEXT := NULLIF(btrim(COALESCE(p_payload->>'sceneCode', '')), '');
    v_customer BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_title TEXT := btrim(COALESCE(p_payload->>'title', ''));
    v_policy TEXT := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'discountPolicy', '')), ''), 'ALLOW_ALL');
    v_valid TIMESTAMPTZ := NULLIF(p_payload->>'validUntil', '')::timestamptz;
    v_items JSONB := COALESCE(p_payload->'items', '[]'::jsonb);
    v_item JSONB;
BEGIN
    IF v_scene IS NULL OR v_scene !~ '^[A-Za-z0-9_-]{4,32}$' OR v_customer IS NULL
       OR v_title = '' OR char_length(v_title) > 128
       OR v_policy NOT IN ('DISALLOWED', 'SPECIFIC_COUPONS', 'ALLOW_ALL') OR v_valid IS NULL
       OR jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) > 50 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '专属报价参数不合法');
    END IF;
    IF v_id IS NOT NULL THEN
        UPDATE cbos.customer_quote AS q
           SET scene_code = v_scene, customer_id = v_customer, title = v_title,
               discount_policy = v_policy, allowed_coupon_ids = COALESCE(p_payload->'allowedCouponIds', '[]'::jsonb),
               valid_until = v_valid, updated_at = NOW()
         WHERE q.id = v_id AND q.tenant_id = p_tenant_id;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '报价单不存在');
        END IF;
    ELSE
        INSERT INTO cbos.customer_quote
            (tenant_id, scene_code, customer_id, title, discount_policy, allowed_coupon_ids, valid_until)
        VALUES (p_tenant_id, v_scene, v_customer, v_title, v_policy,
                COALESCE(p_payload->'allowedCouponIds', '[]'::jsonb), v_valid)
        RETURNING id INTO v_id;
    END IF;
    DELETE FROM cbos.customer_quote_item WHERE tenant_id = p_tenant_id AND quote_id = v_id;
    FOR v_item IN SELECT value FROM jsonb_array_elements(v_items) LOOP
        INSERT INTO cbos.customer_quote_item (tenant_id, quote_id, sku_id, price_cents, quantity)
        VALUES (p_tenant_id, v_id,
                NULLIF(v_item->>'skuId', '')::bigint,
                COALESCE(NULLIF(v_item->>'priceCents', '')::bigint, 0),
                COALESCE(NULLIF(v_item->>'quantity', '')::integer, 1))
        ON CONFLICT (tenant_id, quote_id, sku_id) DO UPDATE
            SET price_cents = EXCLUDED.price_cents, quantity = EXCLUDED.quantity;
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'title', v_title));
END;
$$;

CREATE OR REPLACE FUNCTION public.customer_quote_get(p_tenant_id bigint, p_scene_code text, p_customer_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_quote cbos.customer_quote%ROWTYPE;
BEGIN
    SELECT * INTO v_quote FROM cbos.customer_quote AS q
    WHERE q.tenant_id = p_tenant_id AND q.scene_code = p_scene_code AND q.customer_id = p_customer_id
      AND q.status = 0 AND q.valid_until > NOW()
    ORDER BY q.id DESC LIMIT 1;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'QUOTE_NOT_FOUND', 'message', '暂无有效专属报价');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_quote.id, 'title', v_quote.title, 'discountPolicy', v_quote.discount_policy,
        'allowedCouponIds', v_quote.allowed_coupon_ids,
        'validUntil', to_char(v_quote.valid_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'skuId', i.sku_id, 'priceCents', i.price_cents, 'quantity', i.quantity
            ) ORDER BY i.id)
            FROM cbos.customer_quote_item AS i
            WHERE i.tenant_id = v_quote.tenant_id AND i.quote_id = v_quote.id
        ), '[]'::jsonb)
    ));
END;
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'collection_activity_upsert(bigint, jsonb)',
        'collection_activity_list(bigint)',
        'collection_participant_apply(bigint, jsonb)',
        'collection_payment_success(bigint, jsonb)',
        'collection_participant_refund(bigint, bigint)',
        'customer_quote_upsert(bigint, jsonb)',
        'customer_quote_get(bigint, text, bigint)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
