-- ============================================================================
-- 0043_mall_fulfillment：商城 6.2 express 履约签收联动与订单渠道维度
-- 约定：物流回调签收时推进 MALL 订单至已完成；订单查询/导出补齐 channel 与金额拆分；
--       订单详情附带运单轨迹供 Web 商城订单管理与凭证打印。
-- 安全：全部函数 SECURITY DEFINER + 固定 search_path + 仅授 service_role；列表与导出不返回地址快照。
-- 幂等：回调仍以 (tenant_id, delivery_id, event_id) 幂等；订单完成由 order_transition 状态机守卫。
-- ============================================================================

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
    v_transition jsonb;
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
    IF v_status IN ('DELIVERED', 'FINISHED') AND v_row.order_id IS NOT NULL THEN
        IF EXISTS (
            SELECT 1 FROM cbos.orders AS o
            WHERE o.tenant_id = v_row.tenant_id AND o.id = v_row.order_id
              AND o.channel = 'MALL' AND o.status = 3
        ) THEN
            v_transition := public.order_transition(v_row.tenant_id, v_row.order_id, 4, '物流签收完成');
        END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'ignored', false, 'isIdempotent', false,
        'deliveryId', v_row.id, 'tenantId', v_row.tenant_id, 'orderId', v_row.order_id, 'status', v_status,
        'orderCompleted', COALESCE(v_transition->>'ok', 'false')::boolean,
        'orderTransitionError', CASE
            WHEN v_transition IS NOT NULL AND v_transition->>'ok' = 'false' THEN v_transition->>'message'
            ELSE NULL
        END);
END;
$$;

REVOKE ALL ON FUNCTION public.logistics_callback_apply(text, text, text, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.logistics_callback_apply(text, text, text, text, jsonb, text) TO service_role;

-- 订单列表：新增 channel 筛选与商城金额维度，不返回地址快照
CREATE OR REPLACE FUNCTION public.order_list(p_tenant_id bigint, p_query jsonb)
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
    v_status INTEGER := NULLIF(p_query->>'status', '')::integer;
    v_channel TEXT := NULLIF(btrim(COALESCE(p_query->>'channel', '')), '');
    v_agent_id BIGINT := NULLIF(p_query->>'agentId', '')::bigint;
    v_scene_id BIGINT := NULLIF(p_query->>'sceneId', '')::bigint;
    v_keyword TEXT := btrim(COALESCE(p_query->>'keyword', ''));
    v_result jsonb;
BEGIN
    IF v_channel IS NOT NULL AND v_channel NOT IN ('POS', 'DELIVERY', 'MALL') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单来源不合法');
    END IF;
    WITH filtered AS (
        SELECT
            o.*,
            (SELECT COUNT(*)::integer FROM cbos.order_items AS i
             WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id) AS item_count
        FROM cbos.orders AS o
        WHERE o.tenant_id = p_tenant_id
          AND (v_status IS NULL OR o.status = v_status)
          AND (v_channel IS NULL OR o.channel = v_channel)
          AND (v_agent_id IS NULL OR o.agent_id = v_agent_id)
          AND (v_scene_id IS NULL OR o.scene_id = v_scene_id)
          AND (v_keyword = ''
               OR position(lower(v_keyword) IN lower(o.order_no)) > 0
               OR position(lower(v_keyword) IN lower(o.receiver_name)) > 0)
    ),
    paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', o.id,
                'orderNo', o.order_no,
                'storeId', o.store_id,
                'sceneId', o.scene_id,
                'agentId', o.agent_id,
                'sharerId', o.sharer_id,
                'channel', o.channel,
                'fulfillmentType', o.fulfillment_type,
                'totalAmountCents', o.total_amount_cents,
                'paidAmountCents', o.paid_amount_cents,
                'goodsAmountCents', o.goods_amount_cents,
                'freightFeeCents', o.freight_fee_cents,
                'status', o.status,
                'receiverName', o.receiver_name,
                'receiverPhone', o.receiver_phone,
                'receiverAddr', o.receiver_addr,
                'remark', o.remark,
                'itemCount', o.item_count,
                'paidAt', to_char(o.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'createdAt', to_char(o.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'updatedAt', to_char(o.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY o.created_at DESC, o.id DESC)
            FROM paged AS o
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.order_list(bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.order_list(bigint, jsonb) TO service_role;

-- 订单详情：补齐商城字段、地址快照与运单轨迹
CREATE OR REPLACE FUNCTION public.order_get(p_tenant_id bigint, p_order_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', o.id,
        'orderNo', o.order_no,
        'storeId', o.store_id,
        'sceneId', o.scene_id,
        'agentId', o.agent_id,
        'sharerId', o.sharer_id,
        'channel', o.channel,
        'fulfillmentType', o.fulfillment_type,
        'totalAmountCents', o.total_amount_cents,
        'paidAmountCents', o.paid_amount_cents,
        'goodsAmountCents', o.goods_amount_cents,
        'freightFeeCents', o.freight_fee_cents,
        'status', o.status,
        'receiverName', o.receiver_name,
        'receiverPhone', o.receiver_phone,
        'receiverAddr', o.receiver_addr,
        'addressSnapshot', o.address_snapshot,
        'remark', o.remark,
        'paidAt', to_char(o.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'shippedAt', to_char(o.shipped_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'finishedAt', to_char(o.finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'createdAt', to_char(o.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(o.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', i.id,
                'spuId', i.spu_id,
                'skuId', i.sku_id,
                'spuTitle', i.spu_title,
                'skuName', i.sku_name,
                'priceCents', i.price_cents,
                'quantity', i.quantity,
                'totalCents', i.total_cents
            ) ORDER BY i.id)
            FROM cbos.order_items AS i
            WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id
        ), '[]'::jsonb),
        'delivery', (
            SELECT jsonb_build_object(
                'waybillNo', d.waybill_no,
                'provider', d.provider,
                'status', d.status,
                'trackingJson', d.tracking_json
            )
            FROM cbos.delivery AS d
            WHERE d.tenant_id = o.tenant_id AND d.order_id = o.id
            ORDER BY d.id DESC LIMIT 1
        ),
        'agentSale', (
            SELECT jsonb_build_object(
                'agentId', s.agent_id,
                'amountCents', s.amount_cents,
                'commissionRate', s.commission_rate::text,
                'commissionCents', s.commission_cents,
                'status', s.status
            )
            FROM cbos.agent_sales_records AS s
            WHERE s.tenant_id = o.tenant_id AND s.order_id = o.id LIMIT 1
        )
    )
    FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.id = p_order_id
    LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.order_get(bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.order_get(bigint, bigint) TO service_role;

-- 订单导出：支持 channel 维度筛选与金额拆分，审计记录筛选渠道但不落关键词原文
CREATE OR REPLACE FUNCTION public.order_export(p_tenant_id bigint, p_query jsonb, p_operator text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_status INTEGER := NULL;
    v_channel TEXT := NULLIF(btrim(COALESCE(v_query->>'channel', '')), '');
    v_agent_id BIGINT := NULL;
    v_scene_id BIGINT := NULL;
    v_keyword TEXT := btrim(COALESCE(v_query->>'keyword', ''));
    v_operator TEXT := NULLIF(btrim(COALESCE(p_operator, '')), '');
    v_limit INTEGER := 1000;
    v_now TIMESTAMPTZ := NOW();
    v_items jsonb;
    v_total INTEGER;
BEGIN
    IF v_channel IS NOT NULL AND v_channel NOT IN ('POS', 'DELIVERY', 'MALL') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单来源不合法');
    END IF;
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
          AND (v_channel IS NULL OR o.channel = v_channel)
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
                'channel', o.channel,
                'sceneId', o.scene_id,
                'agentId', o.agent_id,
                'totalAmountCents', o.total_amount_cents,
                'paidAmountCents', o.paid_amount_cents,
                'goodsAmountCents', o.goods_amount_cents,
                'freightFeeCents', o.freight_fee_cents,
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
            'channel', v_channel,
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

REVOKE ALL ON FUNCTION public.order_export(bigint, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.order_export(bigint, jsonb, text) TO service_role;
