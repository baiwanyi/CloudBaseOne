-- ============================================================================
-- 0086_miniprogram_customer：小程序顾客态订单、售后与物流只读查询
-- 约定：全部按 (tenant_id, customer_id) 强制归属过滤；返回字段白名单，手机号不回显。
-- 安全：函数 SECURITY DEFINER 且仅授 service_role，不接受客户端传入 tenant_id 或 customer_id。
-- 幂等：CREATE OR REPLACE FUNCTION，授权前先 REVOKE FROM PUBLIC。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.mall_customer_orders(
    p_tenant_id bigint,
    p_customer_id bigint,
    p_status text,
    p_page integer,
    p_page_size integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_total bigint;
    v_items jsonb;
BEGIN
    IF p_tenant_id <= 0 OR p_customer_id <= 0 THEN
        RAISE EXCEPTION 'INVALID_PARAMS';
    END IF;
    SELECT count(*) INTO v_total FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.customer_id = p_customer_id
      AND (p_status IS NULL OR p_status = '' OR
           CASE o.status
               WHEN 1 THEN 'PENDING_PAY' WHEN 2 THEN 'PENDING_SHIP' WHEN 3 THEN 'SHIPPED'
               WHEN 4 THEN 'COMPLETED' WHEN 5 THEN 'CANCELLED' WHEN 6 THEN 'REFUNDING'
               ELSE 'REFUNDED'
           END = p_status);
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', o.id,
        'orderNo', o.order_no,
        'status', CASE o.status
            WHEN 1 THEN 'PENDING_PAY' WHEN 2 THEN 'PENDING_SHIP' WHEN 3 THEN 'SHIPPED'
            WHEN 4 THEN 'COMPLETED' WHEN 5 THEN 'CANCELLED' WHEN 6 THEN 'REFUNDING'
            ELSE 'REFUNDED'
        END,
        'totalAmountCents', o.total_amount_cents,
        'paidAmountCents', o.paid_amount_cents,
        'receiverName', o.receiver_name,
        'createdAt', o.created_at,
        'paidAt', o.paid_at,
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'spuId', i.spu_id, 'skuId', i.sku_id,
                'spuTitle', i.spu_title, 'skuName', i.sku_name,
                'priceCents', i.price_cents, 'quantity', i.quantity, 'totalCents', i.total_cents
            ) ORDER BY i.id)
            FROM cbos.order_items AS i
            WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id
        ), '[]'::jsonb)
    ) ORDER BY o.created_at DESC, o.id DESC), '[]'::jsonb)
    INTO v_items
    FROM (
        SELECT * FROM cbos.orders
        WHERE tenant_id = p_tenant_id AND customer_id = p_customer_id
          AND (p_status IS NULL OR p_status = '' OR
               CASE status
                   WHEN 1 THEN 'PENDING_PAY' WHEN 2 THEN 'PENDING_SHIP' WHEN 3 THEN 'SHIPPED'
                   WHEN 4 THEN 'COMPLETED' WHEN 5 THEN 'CANCELLED' WHEN 6 THEN 'REFUNDING'
                   ELSE 'REFUNDED'
               END = p_status)
        ORDER BY created_at DESC, id DESC
        LIMIT p_page_size OFFSET (p_page - 1) * p_page_size
    ) AS o;
    RETURN jsonb_build_object('items', v_items, 'total', v_total, 'page', p_page, 'pageSize', p_page_size);
END;
$$;

CREATE OR REPLACE FUNCTION public.mall_customer_after_sales(
    p_tenant_id bigint,
    p_customer_id bigint,
    p_page integer,
    p_page_size integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_total bigint;
    v_items jsonb;
BEGIN
    IF p_tenant_id <= 0 OR p_customer_id <= 0 THEN
        RAISE EXCEPTION 'INVALID_PARAMS';
    END IF;
    SELECT count(*) INTO v_total FROM cbos.after_sale_order AS a
    WHERE a.tenant_id = p_tenant_id AND a.customer_id = p_customer_id;
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', a.id,
        'orderId', a.order_id,
        'type', a.type,
        'reason', a.reason,
        'status', a.status,
        'refundAmountCents', a.refund_amount_cents,
        'refundNo', a.refund_no,
        'createdAt', a.created_at,
        'auditedAt', a.audited_at
    ) ORDER BY a.created_at DESC, a.id DESC), '[]'::jsonb)
    INTO v_items
    FROM cbos.after_sale_order AS a
    WHERE a.tenant_id = p_tenant_id AND a.customer_id = p_customer_id
    ORDER BY a.created_at DESC, a.id DESC
    LIMIT p_page_size OFFSET (p_page - 1) * p_page_size;
    RETURN jsonb_build_object('items', v_items, 'total', v_total, 'page', p_page, 'pageSize', p_page_size);
END;
$$;

CREATE OR REPLACE FUNCTION public.mall_customer_logistics(
    p_tenant_id bigint,
    p_customer_id bigint,
    p_order_no text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_order_id bigint;
    v_result jsonb;
BEGIN
    SELECT id INTO v_order_id FROM cbos.orders
    WHERE tenant_id = p_tenant_id AND order_no = p_order_no AND customer_id = p_customer_id;
    IF v_order_id IS NULL THEN
        RETURN NULL;
    END IF;
    SELECT jsonb_build_object(
        'orderNo', p_order_no,
        'provider', d.provider,
        'waybillNo', d.waybill_no,
        'status', d.status,
        'tracking', d.tracking_json,
        'updatedAt', d.updated_at
    ) INTO v_result
    FROM cbos.delivery AS d
    WHERE d.tenant_id = p_tenant_id AND d.order_id = v_order_id
    ORDER BY d.created_at DESC LIMIT 1;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.mall_customer_order_id(
    p_tenant_id bigint,
    p_customer_id bigint,
    p_order_no text
) RETURNS bigint
LANGUAGE sql SECURITY DEFINER SET search_path = cbos, public
AS $$
    SELECT id FROM cbos.orders
    WHERE tenant_id = p_tenant_id AND customer_id = p_customer_id AND order_no = p_order_no
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.mall_customer_orders(bigint, bigint, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mall_customer_after_sales(bigint, bigint, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mall_customer_logistics(bigint, bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mall_customer_order_id(bigint, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mall_customer_orders(bigint, bigint, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.mall_customer_after_sales(bigint, bigint, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.mall_customer_logistics(bigint, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mall_customer_order_id(bigint, bigint, text) TO service_role;
