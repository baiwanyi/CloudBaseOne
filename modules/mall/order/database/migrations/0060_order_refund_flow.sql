-- ============================================================================
-- 0060_order_refund_flow：订单退款联动、发货幂等与导出审计
-- 复用约定：与 modules/order/database/schema/0016_order_rpc.sql、
--           modules/payment/database/schema/0002_payment_rpc.sql 的最终定义保持一致；
--           本迁移面向既有库增量补齐，新库由 schema 文件直接建最终态。
-- 关键约束：refund.from_status 固化申请前订单状态供拒绝/部分退款回退；订单状态白名单去掉
--           2/3/4 直达已退款，统一走 5 退款中；order_export_log 启用 FORCE RLS；
--           所有函数 SECURITY DEFINER，撤销 PUBLIC 仅授 service_role。
-- 幂等：ADD COLUMN IF NOT EXISTS、约束存在性判断、CREATE TABLE/INDEX IF NOT EXISTS、
--       CREATE OR REPLACE FUNCTION 均可重复执行。
-- ============================================================================

ALTER TABLE cbos.refund ADD COLUMN IF NOT EXISTS from_status SMALLINT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'ck_refund_from_status'
          AND conrelid = 'cbos.refund'::regclass
    ) THEN
        ALTER TABLE cbos.refund
            ADD CONSTRAINT ck_refund_from_status CHECK (from_status IS NULL OR from_status BETWEEN 1 AND 7);
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS cbos.order_export_log (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    operator   TEXT NULL,
    filters    JSONB NOT NULL DEFAULT '{}'::jsonb,
    row_count  INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_order_export_log_tenant ON cbos.order_export_log (tenant_id, created_at DESC);

ALTER TABLE cbos.order_export_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.order_export_log FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos.order_export_log;
CREATE POLICY tenant_isolation ON cbos.order_export_log
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

-- ----------------------------------------------------------------------------
-- 函数重放：退款申请/审批/回调与订单状态机、发货、导出
-- ----------------------------------------------------------------------------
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

CREATE OR REPLACE FUNCTION public.order_transition(
    p_tenant_id bigint,
    p_order_id bigint,
    p_status integer,
    p_remark text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order cbos.orders%ROWTYPE;
    v_rollback jsonb;
    v_error_code TEXT := 'VALIDATION';
BEGIN
    IF p_status IS NULL OR p_status NOT BETWEEN 1 AND 7 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单状态不合法');
    END IF;
    SELECT * INTO v_order FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '订单不存在');
    END IF;
    IF NOT (
        (v_order.status = 1 AND p_status IN (2, 7))
        OR (v_order.status = 2 AND p_status IN (3, 5))
        OR (v_order.status = 3 AND p_status IN (4, 5))
        OR (v_order.status = 4 AND p_status = 5)
        OR (v_order.status = 5 AND p_status IN (2, 3, 4, 6))
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '不允许的订单状态流转');
    END IF;
    IF p_status IN (6, 7) THEN
        v_rollback := public.product_stock_rollback(p_tenant_id, v_order.order_no);
        IF v_rollback->>'ok' <> 'true' THEN
            v_error_code := COALESCE(v_rollback->>'code', 'VALIDATION');
            RAISE EXCEPTION '%', COALESCE(v_rollback->>'message', '库存回滚失败');
        END IF;
        UPDATE cbos.agent_sales_records AS s
        SET status = 2, settled_at = NOW()
        WHERE s.tenant_id = p_tenant_id AND s.order_id = p_order_id AND s.status = 0;
    END IF;
    IF p_status = 4 THEN
        UPDATE cbos.scene_products AS sp
        SET sold_count = sp.sold_count + summed.quantity, updated_at = NOW()
        FROM (
            SELECT i.spu_id, SUM(i.quantity)::integer AS quantity
            FROM cbos.order_items AS i
            WHERE i.tenant_id = p_tenant_id AND i.order_id = p_order_id
            GROUP BY i.spu_id
        ) AS summed
        WHERE sp.tenant_id = p_tenant_id AND sp.scene_id = v_order.scene_id AND sp.spu_id = summed.spu_id;
    END IF;
    UPDATE cbos.orders AS o
    SET status = p_status,
        remark = COALESCE(NULLIF(btrim(COALESCE(p_remark, '')), ''), o.remark),
        paid_at = CASE WHEN p_status = 2 THEN NOW() ELSE o.paid_at END,
        paid_amount_cents = CASE WHEN p_status = 2 THEN o.total_amount_cents ELSE o.paid_amount_cents END,
        shipped_at = CASE WHEN p_status = 3 THEN NOW() ELSE o.shipped_at END,
        finished_at = CASE WHEN p_status = 4 THEN NOW() ELSE o.finished_at END,
        updated_at = NOW()
    WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_order_id, 'status', p_status));
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', v_error_code, 'message', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.order_ship(p_tenant_id bigint, p_order_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order cbos.orders%ROWTYPE;
    v_now TIMESTAMPTZ := NOW();
BEGIN
    SELECT * INTO v_order FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '订单不存在');
    END IF;
    IF v_order.status = 3 AND v_order.shipped_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_order.id, 'status', 3,
            'shippedAt', to_char(v_order.shipped_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'isIdempotent', true
        ));
    END IF;
    IF v_order.status <> 2 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '仅待发货订单可发货');
    END IF;
    UPDATE cbos.orders AS o
    SET status = 3, shipped_at = v_now, updated_at = v_now
    WHERE o.tenant_id = p_tenant_id AND o.id = p_order_id AND o.status = 2;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单状态已变更');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', p_order_id, 'status', 3,
        'shippedAt', to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.order_export(p_tenant_id bigint, p_query jsonb, p_operator text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_status INTEGER := NULL;
    v_agent_id BIGINT := NULL;
    v_scene_id BIGINT := NULL;
    v_keyword TEXT := btrim(COALESCE(v_query->>'keyword', ''));
    v_operator TEXT := NULLIF(btrim(COALESCE(p_operator, '')), '');
    v_limit INTEGER := 1000;
    v_now TIMESTAMPTZ := NOW();
    v_items jsonb;
    v_total INTEGER;
BEGIN
    IF COALESCE(v_query->>'status', '') <> '' THEN
        BEGIN
            v_status := (v_query->>'status')::integer;
        EXCEPTION WHEN others THEN
            v_status := NULL;
        END;
        IF v_status IS NULL OR v_status NOT BETWEEN 1 AND 7 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单状态不合法');
        END IF;
    END IF;
    IF COALESCE(v_query->>'agentId', '') <> '' THEN
        BEGIN
            v_agent_id := (v_query->>'agentId')::bigint;
        EXCEPTION WHEN others THEN
            v_agent_id := NULL;
        END;
        IF v_agent_id IS NULL OR v_agent_id <= 0 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '代理商 ID 不合法');
        END IF;
    END IF;
    IF COALESCE(v_query->>'sceneId', '') <> '' THEN
        BEGIN
            v_scene_id := (v_query->>'sceneId')::bigint;
        EXCEPTION WHEN others THEN
            v_scene_id := NULL;
        END;
        IF v_scene_id IS NULL OR v_scene_id <= 0 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '场景 ID 不合法');
        END IF;
    END IF;
    WITH filtered AS (
        SELECT
            o.*,
            (SELECT COUNT(*)::integer FROM cbos.order_items AS i
             WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id) AS item_count
        FROM cbos.orders AS o
        WHERE o.tenant_id = p_tenant_id
          AND (v_status IS NULL OR o.status = v_status)
          AND (v_agent_id IS NULL OR o.agent_id = v_agent_id)
          AND (v_scene_id IS NULL OR o.scene_id = v_scene_id)
          AND (v_keyword = ''
               OR position(lower(v_keyword) IN lower(o.order_no)) > 0
               OR position(lower(v_keyword) IN lower(o.receiver_name)) > 0)
    ), limited AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_limit
    )
    SELECT
        COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', o.id,
                'orderNo', o.order_no,
                'sceneId', o.scene_id,
                'agentId', o.agent_id,
                'totalAmountCents', o.total_amount_cents,
                'paidAmountCents', o.paid_amount_cents,
                'status', o.status,
                'itemCount', o.item_count,
                'paidAt', to_char(o.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'shippedAt', to_char(o.shipped_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'finishedAt', to_char(o.finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'createdAt', to_char(o.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY o.created_at DESC, o.id DESC)
            FROM limited AS o
        ), '[]'::jsonb),
        (SELECT COUNT(*)::integer FROM filtered)
    INTO v_items, v_total;
    INSERT INTO cbos.order_export_log (tenant_id, operator, filters, row_count, created_at)
    VALUES (
        p_tenant_id,
        v_operator,
        jsonb_build_object(
            'status', v_status,
            'agentId', v_agent_id,
            'sceneId', v_scene_id,
            'hasKeyword', v_keyword <> ''
        ),
        jsonb_array_length(v_items),
        v_now
    );
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'items', v_items,
        'total', v_total,
        'exportedAt', to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ));
END;
$$;

-- ----------------------------------------------------------------------------
-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.payment_refund_apply (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.payment_refund_audit (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.payment_refund_callback_apply (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.order_transition (bigint, bigint, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.order_ship (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.order_export (bigint, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.payment_refund_apply (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.payment_refund_audit (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.payment_refund_callback_apply (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.order_transition (bigint, bigint, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.order_ship (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.order_export (bigint, jsonb, text) TO service_role;
