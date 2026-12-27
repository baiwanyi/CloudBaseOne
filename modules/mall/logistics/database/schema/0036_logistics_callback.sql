-- ============================================================================
-- 0036_logistics_callback：物流回调事件表与回调应用 RPC（反查租户、事件幂等、状态机推进）
-- 复用约定：云函数完成验签与 5 分钟防重放后，经 RdbService.rpc 调用本函数原子落库。
-- 安全：事件表启用 ENABLE + FORCE RLS（tenant_isolation）；SECURITY DEFINER + 固定 search_path；
--       按运单号/配送单号跨租户反查归属，仅授 service_role；不返回收货信息与凭据。
-- 幂等：同 (tenant_id, delivery_id, event_id) 重复事件、同状态或不允许的状态流转均返回 ignored 且不改状态。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.logistics_callback_event (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    delivery_id BIGINT NOT NULL,
    event_id    TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT '',
    raw_hash    TEXT NOT NULL DEFAULT '',
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_logistics_callback_event UNIQUE (tenant_id, delivery_id, event_id),
    CONSTRAINT ck_logistics_callback_event_id CHECK (event_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
    CONSTRAINT ck_logistics_callback_event_status CHECK (char_length(status) <= 32),
    CONSTRAINT ck_logistics_callback_event_hash CHECK (char_length(raw_hash) <= 128)
);
CREATE INDEX IF NOT EXISTS idx_logistics_callback_event_delivery
    ON cbos.logistics_callback_event (delivery_id, received_at DESC);

ALTER TABLE cbos.logistics_callback_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.logistics_callback_event FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos.logistics_callback_event;
CREATE POLICY tenant_isolation ON cbos.logistics_callback_event
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

CREATE OR REPLACE FUNCTION public.logistics_callback_apply(
    p_waybill_no text,
    p_flash_order_no text,
    p_event_id text,
    p_status text,
    p_tracking jsonb,
    p_raw_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_waybill text := NULLIF(btrim(COALESCE(p_waybill_no, '')), '');
    v_flash text := NULLIF(btrim(COALESCE(p_flash_order_no, '')), '');
    v_event text := btrim(COALESCE(p_event_id, ''));
    v_status text := btrim(COALESCE(p_status, ''));
    v_hash text := LEFT(btrim(COALESCE(p_raw_hash, '')), 128);
    v_row cbos.delivery%ROWTYPE;
    v_allowed boolean := FALSE;
    v_inserted bigint;
BEGIN
    IF v_waybill IS NULL AND v_flash IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '缺少运单号与配送单号');
    END IF;
    IF v_event = '' OR v_event !~ '^[A-Za-z0-9_.:-]{1,128}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '回调事件标识不合法');
    END IF;
    IF v_status <> '' AND v_status NOT IN (
        'CREATED', 'PRINTED', 'PICKED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED', 'REORDERED',
        'PRE_ORDER', 'WAITING_ACCEPT', 'ACCEPTED', 'DELIVERING', 'FINISHED', 'EXCEPTION', 'RETURN_CONFIRMED'
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '回调状态不合法');
    END IF;
    IF p_tracking IS NOT NULL AND jsonb_typeof(p_tracking) <> 'object' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '轨迹数据须为对象');
    END IF;
    SELECT * INTO v_row
    FROM cbos.delivery AS d
    WHERE (v_waybill IS NOT NULL AND d.waybill_no = v_waybill)
       OR (v_flash IS NOT NULL AND d.flash_order_no = v_flash)
    ORDER BY d.id DESC
    LIMIT 1
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', true, 'ignored', true, 'reason', 'DELIVERY_NOT_FOUND');
    END IF;
    INSERT INTO cbos.logistics_callback_event (tenant_id, delivery_id, event_id, status, raw_hash)
    VALUES (v_row.tenant_id, v_row.id, v_event, v_status, v_hash)
    ON CONFLICT (tenant_id, delivery_id, event_id) DO NOTHING
    RETURNING id INTO v_inserted;
    IF v_inserted IS NULL THEN
        RETURN jsonb_build_object('ok', true, 'ignored', true, 'isIdempotent', true,
            'deliveryId', v_row.id, 'tenantId', v_row.tenant_id, 'status', v_row.status);
    END IF;
    IF v_status = '' OR v_row.status = v_status THEN
        RETURN jsonb_build_object('ok', true, 'ignored', true, 'isIdempotent', true,
            'deliveryId', v_row.id, 'tenantId', v_row.tenant_id, 'status', v_row.status);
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
        RETURN jsonb_build_object('ok', true, 'ignored', true, 'reason', 'TRANSITION_DENIED',
            'deliveryId', v_row.id, 'tenantId', v_row.tenant_id, 'status', v_row.status);
    END IF;
    UPDATE cbos.delivery AS d
    SET status = v_status,
        tracking_json = CASE
            WHEN p_tracking IS NULL THEN d.tracking_json
            ELSE d.tracking_json || p_tracking
        END,
        updated_at = NOW()
    WHERE d.id = v_row.id;
    RETURN jsonb_build_object('ok', true, 'ignored', false, 'isIdempotent', false,
        'deliveryId', v_row.id, 'tenantId', v_row.tenant_id, 'orderId', v_row.order_id, 'status', v_status);
END;
$$;

REVOKE ALL ON FUNCTION public.logistics_callback_apply(text, text, text, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.logistics_callback_apply(text, text, text, text, jsonb, text) TO service_role;
