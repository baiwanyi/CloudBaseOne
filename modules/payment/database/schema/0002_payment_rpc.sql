-- ============================================================================
-- 0002_payment_rpc：支付体系 RPC（统一下单 / 回调幂等 / 退款审批 / 超时关单 / 对账）
--
-- 说明：金额由服务端重算（整数分），三層幂等以 PG 唯一索引与 CAS 为权威；
--       订单状态推进经 public.order_transition 编排，支付模块不直连订单表。
-- 安全：固定 search_path、撤销 PUBLIC 执行权、仅授予 service_role；多步写入异常整体回滚。
-- ============================================================================

-- 统一下单：仅接受 orderId 与渠道，金额由订单重算
CREATE OR REPLACE FUNCTION public.payment_unified_order(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order_id BIGINT := NULLIF(p_payload->>'orderId', '')::bigint;
    v_channel TEXT := COALESCE(NULLIF(p_payload->>'channel', ''), 'WECHAT');
    v_order jsonb;
    v_order_no TEXT;
    v_amount_cents BIGINT;
    v_access_mode TEXT := 'MP_MERCHANT';
    v_existing cbos.payment%ROWTYPE;
    v_payment_id BIGINT;
BEGIN
    IF v_order_id IS NULL OR v_channel NOT IN ('WECHAT', 'ALIPAY') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单 ID 或支付渠道不合法');
    END IF;
    v_order := public.order_get(p_tenant_id, v_order_id);
    IF v_order IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '订单不存在');
    END IF;
    IF (v_order->>'status')::integer <> 1 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单状态不允许支付');
    END IF;
    v_order_no := v_order->>'orderNo';
    v_amount_cents := (v_order->>'totalAmountCents')::bigint;
    SELECT access_mode INTO v_access_mode FROM cbos.tenant_payment_config
    WHERE tenant_id = p_tenant_id LIMIT 1;
    v_access_mode := COALESCE(v_access_mode, 'MP_MERCHANT');

    SELECT * INTO v_existing FROM cbos.payment AS p
    WHERE p.tenant_id = p_tenant_id AND p.order_no = v_order_no
      AND p.status IN ('PENDING', 'PAYING', 'PAID')
    ORDER BY p.id DESC LIMIT 1;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'paymentId', v_existing.id, 'outTradeNo', v_existing.out_trade_no,
            'amountCents', v_existing.amount_cents, 'channel', v_existing.channel,
            'accessMode', v_existing.access_mode, 'isExisting', true
        ));
    END IF;

    INSERT INTO cbos.payment
        (tenant_id, order_id, order_no, channel, access_mode, out_trade_no, amount_cents, status)
    VALUES (p_tenant_id, v_order_id, v_order_no, v_channel, v_access_mode, v_order_no, v_amount_cents, 'PENDING')
    ON CONFLICT (tenant_id, out_trade_no) DO NOTHING
    RETURNING id INTO v_payment_id;
    IF v_payment_id IS NULL THEN
        SELECT * INTO v_existing FROM cbos.payment AS p
        WHERE p.tenant_id = p_tenant_id AND p.out_trade_no = v_order_no LIMIT 1;
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'paymentId', v_existing.id, 'outTradeNo', v_existing.out_trade_no,
            'amountCents', v_existing.amount_cents, 'channel', v_existing.channel,
            'accessMode', v_existing.access_mode, 'isExisting', true
        ));
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'paymentId', v_payment_id, 'outTradeNo', v_order_no,
        'amountCents', v_amount_cents, 'channel', v_channel,
        'accessMode', v_access_mode, 'isExisting', false
    ));
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', SQLERRM);
END;
$$;

-- 支付回调：验签由云函数完成；此处落实回调事件去重、金额重算与订单 CAS
CREATE OR REPLACE FUNCTION public.payment_callback_apply(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_out_trade_no TEXT := NULLIF(btrim(COALESCE(p_payload->>'outTradeNo', '')), '');
    v_transaction_id TEXT := NULLIF(btrim(COALESCE(p_payload->>'transactionId', '')), '');
    v_event_id TEXT := NULLIF(btrim(COALESCE(p_payload->>'eventId', '')), '');
    v_amount_cents BIGINT := NULLIF(p_payload->>'amountCents', '')::bigint;
    v_raw_hash TEXT := COALESCE(p_payload->>'rawHash', '');
    v_payment cbos.payment%ROWTYPE;
    v_inserted BOOLEAN := FALSE;
    v_transition jsonb;
    v_error_code TEXT := 'VALIDATION';
BEGIN
    IF v_out_trade_no IS NULL OR v_event_id IS NULL OR v_amount_cents IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '回调必要字段缺失');
    END IF;
    INSERT INTO cbos.callback_event
        (tenant_id, provider, event_id, out_trade_no, event_type, raw_hash)
    VALUES (p_tenant_id, 'WECHAT', v_event_id, v_out_trade_no, 'PAY_SUCCESS', v_raw_hash)
    ON CONFLICT (tenant_id, provider, event_id, out_trade_no) DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    IF NOT v_inserted THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', true, 'status', 'DUPLICATE'));
    END IF;

    SELECT * INTO v_payment FROM cbos.payment AS p
    WHERE p.tenant_id = p_tenant_id AND p.out_trade_no = v_out_trade_no FOR UPDATE;
    IF NOT FOUND THEN
        v_error_code := 'NOT_FOUND';
        RAISE EXCEPTION '支付单不存在';
    END IF;
    IF v_payment.status IN ('PAID', 'REFUNDED', 'CLOSED') THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', true, 'status', v_payment.status));
    END IF;
    IF abs(v_amount_cents - v_payment.amount_cents) > 1 THEN
        INSERT INTO cbos.reconciliation_log
            (tenant_id, date, channel, order_no, gateway_amount_cents, local_amount_cents, diff_type)
        VALUES (p_tenant_id, to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD'), v_payment.channel,
                v_payment.order_no, v_amount_cents, v_payment.amount_cents, 'AMOUNT_MISMATCH');
        UPDATE cbos.payment SET status = 'MANUAL_REVIEW', updated_at = NOW()
        WHERE id = v_payment.id AND tenant_id = p_tenant_id;
        v_error_code := 'AMOUNT_MISMATCH';
        RAISE EXCEPTION '回调金额与重算金额不一致';
    END IF;

    UPDATE cbos.payment AS p
    SET status = 'PAID',
        transaction_id = COALESCE(v_transaction_id, p.transaction_id),
        raw_callback_hash = v_raw_hash,
        paid_at = NOW(), updated_at = NOW()
    WHERE p.id = v_payment.id AND p.tenant_id = p_tenant_id
      AND p.status IN ('PENDING', 'PAYING');
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', true, 'status', 'PAID'));
    END IF;

    v_transition := public.order_transition(p_tenant_id, v_payment.order_id, 2, NULL);
    IF v_transition->>'ok' <> 'true' THEN
        v_error_code := COALESCE(v_transition->>'code', 'VALIDATION');
        RAISE EXCEPTION '%', COALESCE(v_transition->>'message', '订单状态推进失败');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', false, 'status', 'PAID'));
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', v_error_code, 'message', SQLERRM);
END;
$$;

-- 退款申请：校验订单可售后状态并推进至退款中，累计退款金额 ≤ 实付，按月退款次数上限由服务端控制
CREATE OR REPLACE FUNCTION public.payment_refund_apply(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payment_id BIGINT := NULLIF(p_payload->>'paymentId', '')::bigint;
    v_amount_cents BIGINT := NULLIF(p_payload->>'amountCents', '')::bigint;
    v_reason TEXT := btrim(COALESCE(p_payload->>'reason', ''));
    v_apply_by TEXT := NULLIF(btrim(COALESCE(p_payload->>'applyBy', '')), '');
    v_payment cbos.payment%ROWTYPE;
    v_order cbos.orders%ROWTYPE;
    v_refunded BIGINT := 0;
    v_monthly_count INTEGER := 0;
    v_refund_no TEXT;
    v_refund_id BIGINT;
    v_max_monthly INTEGER := 10;
    v_transition jsonb;
BEGIN
    IF v_payment_id IS NULL OR v_amount_cents IS NULL OR v_amount_cents <= 0 OR v_reason = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '退款金额或原因不合法');
    END IF;
    SELECT * INTO v_payment FROM cbos.payment AS p
    WHERE p.id = v_payment_id AND p.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '支付单不存在');
    END IF;
    IF v_payment.status <> 'PAID' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '仅已支付订单可申请退款');
    END IF;
    SELECT * INTO v_order FROM cbos.orders AS o
    WHERE o.id = v_payment.order_id AND o.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '订单不存在');
    END IF;
    IF v_order.status = 5 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单存在处理中的退款申请');
    END IF;
    IF v_order.status NOT IN (2, 3, 4) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '当前订单状态不允许申请退款');
    END IF;
    IF v_order.status = 4 AND v_order.finished_at IS NOT NULL
       AND v_order.finished_at < NOW() - INTERVAL '7 days' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '已超过售后申请期限');
    END IF;
    SELECT COALESCE(SUM(r.amount_cents), 0)::bigint INTO v_refunded
    FROM cbos.refund AS r
    WHERE r.tenant_id = p_tenant_id AND r.payment_id = v_payment_id AND r.status <> 'FAILED';
    IF v_refunded + v_amount_cents > v_payment.amount_cents THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '累计退款金额不能超过实付金额');
    END IF;
    SELECT COUNT(*)::integer INTO v_monthly_count FROM cbos.refund AS r
    WHERE r.tenant_id = p_tenant_id AND r.payment_id = v_payment_id
      AND r.created_at >= date_trunc('month', NOW());
    IF v_monthly_count >= v_max_monthly THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '本月退款次数已达上限');
    END IF;
    v_transition := public.order_transition(p_tenant_id, v_payment.order_id, 5, NULL);
    IF COALESCE(v_transition->>'ok', 'false') <> 'true' THEN
        RETURN jsonb_build_object('ok', false,
            'code', COALESCE(v_transition->>'code', 'VALIDATION'),
            'message', COALESCE(v_transition->>'message', '订单退款状态推进失败'));
    END IF;

    v_refund_no := 'R' || to_char(NOW() AT TIME ZONE 'UTC', 'YYYYMMDD')
        || '_' || substr(md5(random()::text || p_payload::text), 1, 10);
    INSERT INTO cbos.refund
        (tenant_id, order_id, from_status, payment_id, refund_no, amount_cents, reason, status, apply_by)
    VALUES (p_tenant_id, v_payment.order_id, v_order.status, v_payment.id, v_refund_no, v_amount_cents, v_reason, 'APPLY', v_apply_by)
    RETURNING id INTO v_refund_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_refund_id, 'refundNo', v_refund_no));
END;
$$;

-- 退款审批：申请人与审批人不得为同一账号；拒绝时按申请前状态回退订单
CREATE OR REPLACE FUNCTION public.payment_refund_audit(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_approved BOOLEAN := COALESCE(NULLIF(p_payload->>'approved', '')::boolean, FALSE);
    v_audit_by TEXT := NULLIF(btrim(COALESCE(p_payload->>'auditBy', '')), '');
    v_refund cbos.refund%ROWTYPE;
    v_order cbos.orders%ROWTYPE;
    v_out_trade_no TEXT;
    v_payment_cents BIGINT;
    v_transition jsonb;
BEGIN
    IF v_id IS NULL OR v_audit_by IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '审批参数不完整');
    END IF;
    SELECT * INTO v_refund FROM cbos.refund AS r
    WHERE r.id = v_id AND r.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '退款单不存在');
    END IF;
    IF v_refund.status <> 'APPLY' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '退款单当前状态不允许审批');
    END IF;
    IF v_refund.apply_by = v_audit_by THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '申请人与审批人不得为同一账号');
    END IF;
    IF NOT v_approved AND v_refund.from_status IS NOT NULL THEN
        SELECT * INTO v_order FROM cbos.orders AS o
        WHERE o.id = v_refund.order_id AND o.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '订单不存在');
        END IF;
        IF v_order.status = 5 THEN
            v_transition := public.order_transition(p_tenant_id, v_refund.order_id, v_refund.from_status, NULL);
            IF COALESCE(v_transition->>'ok', 'false') <> 'true' THEN
                RETURN jsonb_build_object('ok', false,
                    'code', COALESCE(v_transition->>'code', 'VALIDATION'),
                    'message', COALESCE(v_transition->>'message', '订单状态回退失败'));
            END IF;
        END IF;
    END IF;
    UPDATE cbos.refund AS r
    SET status = CASE WHEN v_approved THEN 'AUDITED' ELSE 'FAILED' END,
        audit_by = v_audit_by, audited_at = NOW(), updated_at = NOW()
    WHERE r.id = v_id AND r.tenant_id = p_tenant_id;
    SELECT p.out_trade_no, p.amount_cents INTO v_out_trade_no, v_payment_cents
    FROM cbos.payment AS p WHERE p.id = v_refund.payment_id AND p.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'status', CASE WHEN v_approved THEN 'AUDITED' ELSE 'FAILED' END,
        'refundNo', v_refund.refund_no, 'outTradeNo', v_out_trade_no,
        'amountCents', v_refund.amount_cents, 'totalAmountCents', v_payment_cents
    ));
END;
$$;

-- 退款回调：幂等落账；全额退款推进订单至已退款，部分退款回退到申请前状态
CREATE OR REPLACE FUNCTION public.payment_refund_callback_apply(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_refund_no TEXT := NULLIF(btrim(COALESCE(p_payload->>'refundNo', '')), '');
    v_event_id TEXT := NULLIF(btrim(COALESCE(p_payload->>'eventId', '')), '');
    v_raw_hash TEXT := COALESCE(p_payload->>'rawHash', '');
    v_refund cbos.refund%ROWTYPE;
    v_payment cbos.payment%ROWTYPE;
    v_refunded BIGINT := 0;
    v_inserted BOOLEAN := FALSE;
    v_transition jsonb;
    v_error_code TEXT := 'VALIDATION';
BEGIN
    IF v_refund_no IS NULL OR v_event_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '退款回调字段缺失');
    END IF;
    INSERT INTO cbos.callback_event
        (tenant_id, provider, event_id, out_trade_no, event_type, raw_hash)
    VALUES (p_tenant_id, 'WECHAT', v_event_id, v_refund_no, 'REFUND_SUCCESS', v_raw_hash)
    ON CONFLICT (tenant_id, provider, event_id, out_trade_no) DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    IF NOT v_inserted THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', true));
    END IF;
    SELECT * INTO v_refund FROM cbos.refund AS r
    WHERE r.tenant_id = p_tenant_id AND r.refund_no = v_refund_no FOR UPDATE;
    IF NOT FOUND THEN
        v_error_code := 'NOT_FOUND';
        RAISE EXCEPTION '退款单不存在';
    END IF;
    IF v_refund.status = 'SUCCESS' THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', true));
    END IF;
    IF v_refund.status <> 'AUDITED' THEN
        v_error_code := 'VALIDATION';
        RAISE EXCEPTION '退款单未经审批，不允许回调入账';
    END IF;
    UPDATE cbos.refund SET status = 'SUCCESS', refunded_at = NOW(), updated_at = NOW()
    WHERE id = v_refund.id AND tenant_id = p_tenant_id;
    SELECT * INTO v_payment FROM cbos.payment AS p
    WHERE p.id = v_refund.payment_id AND p.tenant_id = p_tenant_id FOR UPDATE;
    IF FOUND THEN
        SELECT COALESCE(SUM(r.amount_cents), 0)::bigint INTO v_refunded
        FROM cbos.refund AS r
        WHERE r.tenant_id = p_tenant_id AND r.payment_id = v_payment.id AND r.status = 'SUCCESS';
        IF v_refunded >= v_payment.amount_cents THEN
            UPDATE cbos.payment SET status = 'REFUNDED', updated_at = NOW() WHERE id = v_payment.id;
            v_transition := public.order_transition(p_tenant_id, v_payment.order_id, 6, '全额退款成功');
            IF COALESCE(v_transition->>'ok', 'false') <> 'true' THEN
                v_error_code := COALESCE(v_transition->>'code', 'VALIDATION');
                RAISE EXCEPTION '%', COALESCE(v_transition->>'message', '订单退款状态推进失败');
            END IF;
        ELSIF v_refund.from_status IS NOT NULL THEN
            v_transition := public.order_transition(p_tenant_id, v_payment.order_id, v_refund.from_status, NULL);
            IF COALESCE(v_transition->>'ok', 'false') <> 'true' THEN
                v_error_code := COALESCE(v_transition->>'code', 'VALIDATION');
                RAISE EXCEPTION '%', COALESCE(v_transition->>'message', '订单状态回退失败');
            END IF;
        END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', false, 'status', 'SUCCESS'));
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', v_error_code, 'message', SQLERRM);
END;
$$;

-- 超时关单：30 分钟未支付自动关闭支付单并回补库存
CREATE OR REPLACE FUNCTION public.payment_timeout_close(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_row RECORD;
    v_transition jsonb;
    v_closed INTEGER := 0;
BEGIN
    FOR v_row IN
        SELECT p.id, p.order_id FROM cbos.payment AS p
        WHERE p.tenant_id = p_tenant_id AND p.status = 'PENDING'
          AND p.created_at <= NOW() - INTERVAL '30 minutes'
        ORDER BY p.created_at LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500)
    LOOP
        v_transition := public.order_transition(p_tenant_id, v_row.order_id, 7, '支付超时关单');
        IF v_transition->>'ok' = 'true' THEN
            UPDATE cbos.payment AS p SET status = 'CLOSED', updated_at = NOW()
            WHERE p.id = v_row.id AND p.tenant_id = p_tenant_id;
            v_closed := v_closed + 1;
        END IF;
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('closed', v_closed));
END;
$$;

-- 支付单列表
CREATE OR REPLACE FUNCTION public.payment_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_page INTEGER := GREATEST(COALESCE(NULLIF(p_query->>'page', '')::integer, 1), 1);
    v_page_size INTEGER := LEAST(GREATEST(COALESCE(NULLIF(p_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_status TEXT := NULLIF(p_query->>'status', '');
    v_channel TEXT := NULLIF(p_query->>'channel', '');
    v_keyword TEXT := btrim(COALESCE(p_query->>'keyword', ''));
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT p.* FROM cbos.payment AS p
        WHERE p.tenant_id = p_tenant_id
          AND (v_status IS NULL OR p.status = v_status)
          AND (v_channel IS NULL OR p.channel = v_channel)
          AND (v_keyword = '' OR position(lower(v_keyword) IN lower(p.out_trade_no)) > 0
               OR position(lower(v_keyword) IN lower(p.order_no)) > 0)
    ),
    paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', p.id, 'orderId', p.order_id, 'orderNo', p.order_no,
                'channel', p.channel, 'accessMode', p.access_mode,
                'outTradeNo', p.out_trade_no, 'transactionId', p.transaction_id,
                'amountCents', p.amount_cents, 'status', p.status,
                'rawCallbackHash', p.raw_callback_hash,
                'paidAt', to_char(p.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'updatedAt', to_char(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY p.created_at DESC, p.id DESC)
            FROM paged AS p
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

-- 支付单详情
CREATE OR REPLACE FUNCTION public.payment_get(p_tenant_id bigint, p_payment_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', p.id, 'orderId', p.order_id, 'orderNo', p.order_no,
        'channel', p.channel, 'accessMode', p.access_mode,
        'outTradeNo', p.out_trade_no, 'transactionId', p.transaction_id,
        'amountCents', p.amount_cents, 'status', p.status,
        'rawCallbackHash', p.raw_callback_hash,
        'paidAt', to_char(p.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )
    FROM cbos.payment AS p WHERE p.tenant_id = p_tenant_id AND p.id = p_payment_id LIMIT 1
$$;

-- 退款单列表
CREATE OR REPLACE FUNCTION public.refund_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_page INTEGER := GREATEST(COALESCE(NULLIF(p_query->>'page', '')::integer, 1), 1);
    v_page_size INTEGER := LEAST(GREATEST(COALESCE(NULLIF(p_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_status TEXT := NULLIF(p_query->>'status', '');
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT r.* FROM cbos.refund AS r
        WHERE r.tenant_id = p_tenant_id AND (v_status IS NULL OR r.status = v_status)
    ),
    paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', r.id, 'orderId', r.order_id, 'paymentId', r.payment_id,
                'refundNo', r.refund_no, 'amountCents', r.amount_cents,
                'reason', r.reason, 'status', r.status,
                'applyBy', r.apply_by, 'auditBy', r.audit_by,
                'createdAt', to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'refundedAt', to_char(r.refunded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY r.created_at DESC, r.id DESC)
            FROM paged AS r
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

-- 对账差异列表：支持按处理状态筛选
CREATE OR REPLACE FUNCTION public.reconciliation_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_page INTEGER := GREATEST(COALESCE(NULLIF(p_query->>'page', '')::integer, 1), 1);
    v_page_size INTEGER := LEAST(GREATEST(COALESCE(NULLIF(p_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_status TEXT := NULLIF(p_query->>'status', '');
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT l.* FROM cbos.reconciliation_log AS l
        WHERE l.tenant_id = p_tenant_id
          AND (v_status IS NULL OR l.status = v_status)
    ),
    paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', l.id, 'date', l.date, 'channel', l.channel,
                'orderNo', l.order_no, 'gatewayAmountCents', l.gateway_amount_cents,
                'localAmountCents', l.local_amount_cents, 'diffType', l.diff_type,
                'status', l.status,
                'resolvedAt', to_char(l.resolved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'resolvedBy', l.resolved_by, 'note', l.note,
                'createdAt', to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY l.created_at DESC, l.id DESC)
            FROM paged AS l
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

-- 对账差异标记：OPEN → RESOLVED/IGNORED，重复同状态幂等，不允许更改已处理终态
CREATE OR REPLACE FUNCTION public.reconciliation_resolve(
    p_tenant_id bigint,
    p_id bigint,
    p_status text,
    p_operator text,
    p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_status TEXT := NULLIF(btrim(COALESCE(p_status, '')), '');
    v_operator TEXT := NULLIF(btrim(COALESCE(p_operator, '')), '');
    v_note TEXT := LEFT(NULLIF(btrim(COALESCE(p_note, '')), ''), 512);
    v_row cbos.reconciliation_log%ROWTYPE;
    v_resolved_at TIMESTAMPTZ;
BEGIN
    IF p_id IS NULL OR v_status IS NULL OR v_status NOT IN ('RESOLVED', 'IGNORED') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '对账处理状态不合法');
    END IF;
    IF v_operator IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '处理人不能为空');
    END IF;
    SELECT * INTO v_row FROM cbos.reconciliation_log AS l
    WHERE l.tenant_id = p_tenant_id AND l.id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '对账差异不存在');
    END IF;
    IF v_row.status = v_status THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_row.id, 'status', v_row.status,
            'resolvedAt', to_char(v_row.resolved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'resolvedBy', v_row.resolved_by, 'note', v_row.note, 'isIdempotent', true
        ));
    END IF;
    IF v_row.status <> 'OPEN' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '对账差异已处理，不可更改处理结果');
    END IF;
    v_resolved_at := NOW();
    UPDATE cbos.reconciliation_log AS l
    SET status = v_status, resolved_at = v_resolved_at, resolved_by = v_operator, note = v_note
    WHERE l.tenant_id = p_tenant_id AND l.id = p_id AND l.status = 'OPEN';
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', p_id, 'status', v_status,
        'resolvedAt', to_char(v_resolved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'resolvedBy', v_operator, 'note', v_note, 'isIdempotent', false
    ));
END;
$$;

-- 租户支付接入配置读写（仅掩码字段）
CREATE OR REPLACE FUNCTION public.payment_config_get(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'tenantId', c.tenant_id, 'accessMode', c.access_mode,
        'mchIdMasked', c.mch_id_masked, 'bankCardLast4', c.bank_card_last4,
        'bankName', c.bank_name, 'settlementStatus', c.settlement_status,
        'authorizedAt', to_char(c.authorized_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedBy', c.updated_by,
        'updatedAt', to_char(c.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )
    FROM cbos.tenant_payment_config AS c WHERE c.tenant_id = p_tenant_id LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.payment_config_update(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_mode TEXT := COALESCE(NULLIF(p_payload->>'accessMode', ''), '');
    v_last4 TEXT := NULLIF(btrim(COALESCE(p_payload->>'bankCardLast4', '')), '');
    v_bank TEXT := NULLIF(btrim(COALESCE(p_payload->>'bankName', '')), '');
    v_status TEXT := COALESCE(NULLIF(p_payload->>'settlementStatus', ''), 'PENDING_VERIFY');
    v_updated_by TEXT := NULLIF(btrim(COALESCE(p_payload->>'updatedBy', '')), '');
BEGIN
    IF v_mode NOT IN ('MP_MERCHANT', 'TENANT_MP_AUTH', 'OWN_MCH') OR COALESCE((p_payload->>'isConfirmed')::boolean, FALSE) <> TRUE THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '接入方式不合法或未二次确认');
    END IF;
    IF v_last4 IS NOT NULL AND v_last4 !~ '^\d{4}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '仅允许保存银行卡后四位');
    END IF;
    IF v_status NOT IN ('PENDING_VERIFY', 'ACTIVE', 'UNBOUND') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '结算状态不合法');
    END IF;
    INSERT INTO cbos.tenant_payment_config
        (tenant_id, access_mode, bank_card_last4, bank_name, settlement_status, authorized_at, updated_by)
    VALUES (p_tenant_id, v_mode, v_last4, v_bank, v_status,
            CASE WHEN v_status = 'ACTIVE' THEN NOW() ELSE NULL END, v_updated_by)
    ON CONFLICT (tenant_id) DO UPDATE SET
        access_mode = EXCLUDED.access_mode,
        bank_card_last4 = COALESCE(EXCLUDED.bank_card_last4, cbos.tenant_payment_config.bank_card_last4),
        bank_name = COALESCE(EXCLUDED.bank_name, cbos.tenant_payment_config.bank_name),
        settlement_status = EXCLUDED.settlement_status,
        authorized_at = CASE WHEN EXCLUDED.settlement_status = 'ACTIVE' THEN NOW() ELSE cbos.tenant_payment_config.authorized_at END,
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW();
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('tenantId', p_tenant_id));
END;
$$;

-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
REVOKE ALL ON FUNCTION public.payment_unified_order (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.payment_callback_apply (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.payment_refund_apply (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.payment_refund_audit (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.payment_refund_callback_apply (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.payment_timeout_close (bigint, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.payment_list (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.payment_get (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.refund_list (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reconciliation_list (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reconciliation_resolve (bigint, bigint, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.payment_config_get (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.payment_config_update (bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.payment_unified_order (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.payment_callback_apply (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.payment_refund_apply (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.payment_refund_audit (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.payment_refund_callback_apply (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.payment_timeout_close (bigint, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.payment_list (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.payment_get (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.refund_list (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.reconciliation_list (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.reconciliation_resolve (bigint, bigint, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.payment_config_get (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.payment_config_update (bigint, jsonb) TO service_role;
