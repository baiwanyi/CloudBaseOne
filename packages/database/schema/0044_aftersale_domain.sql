-- ============================================================================
-- 0044_aftersale_domain：商城 6.3 售后最小集（仅退款 / 退货退款）
-- 约定：售后单沿用 orders.customer_id 归属；(tenant_id, order_id, type) 唯一承担幂等；
--       申请人与审批人分离，审批前后状态写 audit_diff_json；原路退款复用 payment_refund_apply/audit。
-- 安全：表启用 ENABLE + FORCE RLS；函数 SECURITY DEFINER + 固定 search_path + 仅授 service_role。
-- 幂等：审核通过时三条会员账本以 order_id + refund_no 幂等回退，重复审批不重复入账。
-- ============================================================================

ALTER TABLE cbos.orders ADD COLUMN IF NOT EXISTS customer_id BIGINT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_customer ON cbos.orders (tenant_id, customer_id, created_at DESC);

-- 订单创建：写入商城顾客归属，其余重算与库存口径与 0042 一致
CREATE OR REPLACE FUNCTION public.order_create(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order_no TEXT := NULLIF(btrim(COALESCE(p_payload->>'orderNo', '')), '');
    v_channel TEXT := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'channel', '')), ''), 'POS');
    v_fulfillment TEXT := NULLIF(btrim(COALESCE(p_payload->>'fulfillmentType', '')), '');
    v_address_snapshot JSONB := p_payload->'addressSnapshot';
    v_customer_id BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_scene_id BIGINT := NULLIF(p_payload->>'sceneId', '')::bigint;
    v_agent_id BIGINT := NULLIF(p_payload->>'agentId', '')::bigint;
    v_sharer_id BIGINT := NULLIF(p_payload->>'sharerId', '')::bigint;
    v_receiver_name TEXT := btrim(COALESCE(p_payload->>'receiverName', ''));
    v_receiver_phone TEXT := btrim(COALESCE(p_payload->>'receiverPhone', ''));
    v_receiver_addr TEXT := btrim(COALESCE(p_payload->>'receiverAddr', ''));
    v_remark TEXT := NULLIF(btrim(COALESCE(p_payload->>'remark', '')), '');
    v_items JSONB := p_payload->'items';
    v_item JSONB;
    v_sku jsonb;
    v_deduct jsonb;
    v_store_id BIGINT;
    v_demand JSONB := '{}'::jsonb;
    v_item_type TEXT;
    v_use_recipe BOOLEAN := FALSE;
    v_recipe_version INTEGER;
    v_recipe_row RECORD;
    v_demand_qty BIGINT;
    v_spu_title TEXT;
    v_spu_code TEXT;
    v_category_id BIGINT;
    v_brand_id BIGINT;
    v_spu_status SMALLINT := 0;
    v_mall_visible BOOLEAN;
    v_price BIGINT;
    v_scene_price BIGINT;
    v_quantity INTEGER;
    v_goods BIGINT := 0;
    v_freight BIGINT := 0;
    v_total BIGINT := 0;
    v_order_id BIGINT;
    v_existing_id BIGINT;
    v_existing_total BIGINT;
    v_rate NUMERIC(5, 4) := 0;
    v_scope_count INTEGER := 0;
    v_error_code TEXT := 'VALIDATION';
BEGIN
    IF v_order_no IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单号不能为空');
    END IF;
    IF v_channel NOT IN ('POS', 'DELIVERY', 'MALL') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单来源不合法');
    END IF;
    IF v_channel = 'MALL' THEN
        IF v_fulfillment IS DISTINCT FROM 'express'
           OR v_customer_id IS NULL OR v_customer_id <= 0
           OR jsonb_typeof(v_address_snapshot) <> 'object'
           OR btrim(COALESCE(v_address_snapshot->>'receiver', '')) = ''
           OR COALESCE(v_address_snapshot->>'phone', '') !~ '^[0-9+\- ]{5,32}$'
           OR btrim(COALESCE(v_address_snapshot->>'detail', '')) = '' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商城订单收货快照或履约方式不合法');
        END IF;
    END IF;
    IF v_receiver_name = '' OR v_receiver_phone = '' OR v_receiver_addr = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '收货信息不能为空');
    END IF;
    IF v_items IS NULL OR jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) = 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单至少需要一件商品');
    END IF;
    SELECT id, total_amount_cents INTO v_existing_id, v_existing_total
    FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.order_no = v_order_no LIMIT 1;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_existing_id, 'orderNo', v_order_no,
            'totalAmountCents', v_existing_total::text, 'isIdempotent', true
        ));
    END IF;

    v_store_id := public._inventory_resolve_store_id(p_tenant_id, NULLIF(p_payload->>'storeId', '')::bigint);
    IF v_store_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'STORE_NOT_FOUND', 'message', '门店不存在或未启用');
    END IF;

    SELECT COUNT(*)::integer INTO v_scope_count FROM cbos.agent_product_scopes AS s
    WHERE s.tenant_id = p_tenant_id AND s.agent_id = v_agent_id;
    IF v_agent_id IS NOT NULL THEN
        SELECT s.commission_rate INTO v_rate FROM cbos.agent_product_scopes AS s
        WHERE s.tenant_id = p_tenant_id AND s.agent_id = v_agent_id
          AND s.commission_rate > 0
        ORDER BY s.commission_rate DESC LIMIT 1;
    END IF;
    v_rate := COALESCE(v_rate, 0);

    INSERT INTO cbos.orders
        (tenant_id, store_id, order_no, channel, fulfillment_type, address_snapshot, customer_id,
         scene_id, agent_id, sharer_id, receiver_name, receiver_phone, receiver_addr, remark)
    VALUES (p_tenant_id, v_store_id, v_order_no, v_channel,
            CASE WHEN v_channel = 'MALL' THEN 'express' ELSE NULL END,
            CASE WHEN v_channel = 'MALL' THEN v_address_snapshot ELSE NULL END,
            CASE WHEN v_channel = 'MALL' THEN v_customer_id ELSE NULL END,
            v_scene_id, v_agent_id, v_sharer_id,
            v_receiver_name, v_receiver_phone, v_receiver_addr, v_remark)
    RETURNING id INTO v_order_id;

    FOR v_item IN SELECT value FROM jsonb_array_elements(v_items) LOOP
        v_quantity := COALESCE(NULLIF(v_item->>'quantity', '')::integer, 0);
        IF v_quantity IS NULL OR v_quantity <= 0 THEN
            v_error_code := 'VALIDATION';
            RAISE EXCEPTION '购买数量必须大于 0';
        END IF;
        v_sku := public.product_sku_resolve_for_order(
            p_tenant_id, NULLIF(v_item->>'skuId', '')::bigint
        );
        IF v_sku IS NULL THEN
            v_error_code := 'NOT_FOUND';
            RAISE EXCEPTION '部分商品或 SKU 不存在';
        END IF;
        v_spu_title := v_sku->>'title';
        v_spu_code := v_sku->>'spuCode';
        v_category_id := (v_sku->>'categoryId')::bigint;
        v_brand_id := (v_sku->>'brandId')::bigint;
        IF (v_sku->>'skuStatus')::integer <> 1 OR (v_sku->>'spuStatus')::integer <> 1 THEN
            v_error_code := 'NOT_FOUND';
            RAISE EXCEPTION '部分商品已下架';
        END IF;
        IF v_channel = 'MALL' THEN
            SELECT p.status, p.mall_visible INTO v_spu_status, v_mall_visible
            FROM cbos.products AS p
            WHERE p.tenant_id = p_tenant_id AND p.id = (v_sku->>'spuId')::bigint LIMIT 1;
            IF NOT FOUND OR v_spu_status <> 1 OR NOT COALESCE(v_mall_visible, false) THEN
                v_error_code := 'PRODUCT_NOT_AVAILABLE';
                RAISE EXCEPTION '部分商品未在商城上架';
            END IF;
        END IF;
        v_price := (v_sku->>'priceCents')::bigint;
        IF v_scene_id IS NOT NULL THEN
            SELECT sp.price_cents INTO v_scene_price FROM cbos.scene_products AS sp
            WHERE sp.tenant_id = p_tenant_id AND sp.scene_id = v_scene_id AND sp.spu_id = (v_sku->>'spuId')::bigint LIMIT 1;
            IF FOUND THEN v_price := v_scene_price; END IF;
        END IF;
        IF v_agent_id IS NOT NULL AND v_scope_count > 0 THEN
            IF NOT EXISTS (
                SELECT 1 FROM cbos.agent_product_scopes AS sc
                WHERE sc.tenant_id = p_tenant_id AND sc.agent_id = v_agent_id AND (
                    (sc.type = 1 AND sc.ref_id = v_category_id)
                    OR (sc.type = 2 AND sc.ref_id = v_brand_id)
                    OR (sc.type = 3 AND sc.ref_code = v_spu_code)
                )
            ) THEN
                v_error_code := 'VALIDATION';
                RAISE EXCEPTION '商品不在代理商销售范围内';
            END IF;
        END IF;
        SELECT sk.item_type, sk.use_recipe INTO v_item_type, v_use_recipe
        FROM cbos.product_skus AS sk
        WHERE sk.tenant_id = p_tenant_id AND sk.id = (v_sku->>'id')::bigint;
        IF v_item_type = 'MATERIAL' THEN
            v_error_code := 'VALIDATION';
            RAISE EXCEPTION '物料不可下单';
        END IF;
        IF v_use_recipe THEN
            SELECT MAX(rc.version) INTO v_recipe_version FROM cbos.recipe AS rc
            WHERE rc.tenant_id = p_tenant_id AND rc.product_sku_id = (v_sku->>'id')::bigint AND rc.status = 1;
            IF v_recipe_version IS NULL THEN
                v_error_code := 'VALIDATION';
                RAISE EXCEPTION '成品未维护配方';
            END IF;
            FOR v_recipe_row IN
                SELECT rc.material_sku_id, rc.quantity FROM cbos.recipe AS rc
                WHERE rc.tenant_id = p_tenant_id AND rc.product_sku_id = (v_sku->>'id')::bigint
                  AND rc.version = v_recipe_version
            LOOP
                v_demand_qty := v_recipe_row.quantity * v_quantity;
                IF v_demand_qty > 100000 THEN
                    v_error_code := 'VALIDATION';
                    RAISE EXCEPTION '配方扣减数量超出单次上限';
                END IF;
                v_demand := jsonb_set(v_demand, ARRAY[v_recipe_row.material_sku_id::text], to_jsonb(COALESCE((v_demand ->> v_recipe_row.material_sku_id::text)::bigint, 0) + v_demand_qty));
            END LOOP;
        ELSE
            v_demand := jsonb_set(v_demand, ARRAY[(v_sku->>'id')], to_jsonb(COALESCE((v_demand ->> (v_sku->>'id'))::bigint, 0) + v_quantity));
        END IF;
        INSERT INTO cbos.order_items
            (tenant_id, order_id, spu_id, sku_id, spu_title, sku_name, price_cents, quantity, total_cents)
        VALUES (p_tenant_id, v_order_id, (v_sku->>'spuId')::bigint, (v_sku->>'id')::bigint,
                v_spu_title, v_sku->>'specName', v_price, v_quantity, v_price * v_quantity);
        v_goods := v_goods + v_price * v_quantity;
    END LOOP;

    FOR v_recipe_row IN
        SELECT e.key AS sku_key, (e.value #>> '{}')::bigint AS need_qty
        FROM jsonb_each(v_demand) AS e
        ORDER BY (e.key)::bigint
    LOOP
        IF v_recipe_row.need_qty > 100000 THEN
            v_error_code := 'VALIDATION';
            RAISE EXCEPTION '订单扣减数量超出单次上限';
        END IF;
        v_deduct := public.inventory_stock_deduct(
            p_tenant_id, v_store_id, v_recipe_row.sku_key::bigint, v_recipe_row.need_qty::integer, v_order_no, 'system'
        );
        IF v_deduct->>'ok' <> 'true' THEN
            v_error_code := COALESCE(v_deduct->>'code', 'VALIDATION');
            RAISE EXCEPTION '%', COALESCE(v_deduct->>'message', '库存扣减失败');
        END IF;
    END LOOP;

    IF v_channel = 'MALL' THEN
        v_freight := public._mall_freight_calculate(p_tenant_id, v_address_snapshot->>'region', v_goods);
        IF v_freight IS NULL THEN
            v_error_code := 'NOT_DELIVERABLE';
            RAISE EXCEPTION '当前收货地区不可配送';
        END IF;
    END IF;
    v_total := v_goods + v_freight;

    UPDATE cbos.orders AS o
       SET total_amount_cents = v_total, goods_amount_cents = v_goods, freight_fee_cents = v_freight
     WHERE o.id = v_order_id AND o.tenant_id = p_tenant_id;
    IF v_agent_id IS NOT NULL THEN
        INSERT INTO cbos.agent_sales_records
            (tenant_id, agent_id, order_id, order_no, amount_cents, commission_rate, commission_cents)
        VALUES (p_tenant_id, v_agent_id, v_order_id, v_order_no, v_goods, v_rate, round(v_goods * v_rate)::bigint)
        ON CONFLICT (tenant_id, order_id, agent_id) DO NOTHING;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_order_id, 'orderNo', v_order_no, 'channel', v_channel,
        'goodsAmountCents', v_goods, 'freightFeeCents', v_freight,
        'totalAmountCents', v_total::text, 'isIdempotent', false
    ));
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', v_error_code, 'message', SQLERRM);
END;
$$;

REVOKE ALL ON FUNCTION public.order_create(bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.order_create(bigint, jsonb) TO service_role;

-- 售后单：仅退款 / 退货退款两类，状态 0 待审核 1 已通过 2 已拒绝
CREATE TABLE IF NOT EXISTS cbos.after_sale_order (
    id                  BIGSERIAL PRIMARY KEY,
    tenant_id           BIGINT NOT NULL,
    customer_id         BIGINT NOT NULL,
    order_id            BIGINT NOT NULL REFERENCES cbos.orders (id) ON DELETE CASCADE,
    type                TEXT NOT NULL,
    reason              TEXT NOT NULL,
    status              SMALLINT NOT NULL DEFAULT 0,
    refund_amount_cents BIGINT NOT NULL,
    submit_by           TEXT NOT NULL,
    audit_by            TEXT NULL,
    refund_no           TEXT NULL,
    audit_diff_json     JSONB NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    audited_at          TIMESTAMPTZ NULL,
    CONSTRAINT uq_after_sale_order UNIQUE (tenant_id, order_id, type),
    CONSTRAINT ck_after_sale_type CHECK (type IN ('REFUND_ONLY', 'RETURN_REFUND')),
    CONSTRAINT ck_after_sale_status CHECK (status IN (0, 1, 2)),
    CONSTRAINT ck_after_sale_amount CHECK (refund_amount_cents > 0),
    CONSTRAINT ck_after_sale_separation CHECK (audit_by IS NULL OR audit_by <> submit_by)
);
CREATE INDEX IF NOT EXISTS idx_after_sale_queue ON cbos.after_sale_order (tenant_id, status, created_at DESC);

ALTER TABLE cbos.after_sale_order ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.after_sale_order FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos.after_sale_order;
CREATE POLICY tenant_isolation ON cbos.after_sale_order
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

-- 售后申请：按订单归属与状态校验，同 (tenant_id, order_id, type) 幂等
CREATE OR REPLACE FUNCTION public.after_sale_submit(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order_id BIGINT := NULLIF(p_payload->>'orderId', '')::bigint;
    v_customer_id BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_type TEXT := NULLIF(btrim(COALESCE(p_payload->>'type', '')), '');
    v_reason TEXT := btrim(COALESCE(p_payload->>'reason', ''));
    v_submit_by TEXT := LEFT(btrim(COALESCE(p_payload->>'submitBy', '')), 128);
    v_order cbos.orders%ROWTYPE;
    v_existing cbos.after_sale_order%ROWTYPE;
    v_id BIGINT;
BEGIN
    IF v_order_id IS NULL OR v_customer_id IS NULL OR v_submit_by = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '售后申请参数不完整');
    END IF;
    IF v_type NOT IN ('REFUND_ONLY', 'RETURN_REFUND') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '售后类型不合法');
    END IF;
    IF v_reason = '' OR char_length(v_reason) > 512 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '售后原因不合法');
    END IF;
    SELECT * INTO v_order FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.id = v_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '订单不存在');
    END IF;
    IF v_order.channel <> 'MALL' OR v_order.customer_id IS DISTINCT FROM v_customer_id THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '订单不属于当前顾客或不是商城订单');
    END IF;
    IF v_order.status NOT IN (2, 3, 4) OR v_order.paid_amount_cents <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '当前订单状态不允许申请售后');
    END IF;
    SELECT * INTO v_existing FROM cbos.after_sale_order AS a
    WHERE a.tenant_id = p_tenant_id AND a.order_id = v_order_id AND a.type = v_type;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_existing.id, 'orderId', v_order_id, 'type', v_type,
            'status', v_existing.status, 'isIdempotent', true
        ));
    END IF;
    INSERT INTO cbos.after_sale_order
        (tenant_id, customer_id, order_id, type, reason, status, refund_amount_cents, submit_by)
    VALUES (p_tenant_id, v_customer_id, v_order_id, v_type, v_reason, 0, v_order.paid_amount_cents, v_submit_by)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'orderId', v_order_id, 'type', v_type,
        'status', 0, 'refundAmountCents', v_order.paid_amount_cents, 'isIdempotent', false
    ));
END;
$$;

REVOKE ALL ON FUNCTION public.after_sale_submit(bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.after_sale_submit(bigint, jsonb) TO service_role;

-- 售后审核：双人分离，通过时原路退款并幂等回退成长值/积分/储值三条账本
CREATE OR REPLACE FUNCTION public.after_sale_audit(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_approved BOOLEAN := COALESCE(NULLIF(p_payload->>'approved', '')::boolean, FALSE);
    v_audit_by TEXT := LEFT(btrim(COALESCE(p_payload->>'auditBy', '')), 128);
    v_row cbos.after_sale_order%ROWTYPE;
    v_payment cbos.payment%ROWTYPE;
    v_refund_apply jsonb;
    v_refund_audit jsonb;
    v_growth_used BIGINT := 0;
    v_point_used BIGINT := 0;
    v_wallet_used BIGINT := 0;
    v_reverse jsonb;
    v_refund_no TEXT;
    v_before_diff JSONB;
    v_after_diff JSONB;
BEGIN
    IF v_id IS NULL OR v_audit_by = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '审核参数不完整');
    END IF;
    SELECT * INTO v_row FROM cbos.after_sale_order AS a
    WHERE a.tenant_id = p_tenant_id AND a.id = v_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '售后单不存在');
    END IF;
    IF v_row.status <> 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '售后单当前状态不允许审核');
    END IF;
    IF v_row.submit_by = v_audit_by THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '申请人与审批人不得为同一账号');
    END IF;
    v_before_diff := jsonb_build_object('status', v_row.status, 'refundNo', v_row.refund_no, 'auditBy', v_row.audit_by);
    IF NOT v_approved THEN
        UPDATE cbos.after_sale_order AS a
           SET status = 2, audit_by = v_audit_by, audited_at = NOW(), updated_at = NOW(),
               audit_diff_json = jsonb_build_object('before', v_before_diff, 'after', jsonb_build_object('status', 2))
         WHERE a.id = v_id AND a.tenant_id = p_tenant_id;
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'status', 2, 'isIdempotent', false));
    END IF;
    SELECT * INTO v_payment FROM cbos.payment AS p
    WHERE p.tenant_id = p_tenant_id AND p.order_id = v_row.order_id AND p.status = 'PAID'
    ORDER BY p.id DESC LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PAYMENT_NOT_FOUND', 'message', '未找到已支付支付单，无法原路退款');
    END IF;
    v_refund_apply := public.payment_refund_apply(p_tenant_id, jsonb_build_object(
        'paymentId', v_payment.id,
        'amountCents', v_row.refund_amount_cents,
        'reason', v_row.reason,
        'applyBy', v_row.submit_by
    ));
    IF COALESCE(v_refund_apply->>'ok', 'false') <> 'true' THEN
        RETURN jsonb_build_object('ok', false,
            'code', COALESCE(v_refund_apply->>'code', 'VALIDATION'),
            'message', COALESCE(v_refund_apply->>'message', '退款申请失败'));
    END IF;
    v_refund_no := v_refund_apply #>> '{data,refundNo}';
    v_refund_audit := public.payment_refund_audit(p_tenant_id, jsonb_build_object(
        'id', (v_refund_apply #>> '{data,id}')::bigint,
        'approved', true,
        'auditBy', v_audit_by
    ));
    IF COALESCE(v_refund_audit->>'ok', 'false') <> 'true' THEN
        RETURN jsonb_build_object('ok', false,
            'code', COALESCE(v_refund_audit->>'code', 'VALIDATION'),
            'message', COALESCE(v_refund_audit->>'message', '退款审批失败'));
    END IF;

    SELECT COALESCE(SUM(l.change_amount), 0) INTO v_growth_used
    FROM cbos.member_growth_log AS l
    WHERE l.tenant_id = p_tenant_id AND l.customer_id = v_row.customer_id
      AND l.order_id = v_row.order_id AND l.type = 'EARN';
    IF v_growth_used > 0 THEN
        v_reverse := public.member_growth_apply(p_tenant_id, v_row.customer_id, v_row.order_id,
            'REFUND_REVERSE', -v_growth_used, v_refund_no, v_audit_by);
        IF COALESCE(v_reverse->>'ok', 'false') <> 'true' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'LEDGER_REVERSE_FAILED', 'message', '成长值回退失败');
        END IF;
    END IF;

    SELECT -COALESCE(SUM(l.change_amount), 0) INTO v_point_used
    FROM cbos.member_point_log AS l
    WHERE l.tenant_id = p_tenant_id AND l.customer_id = v_row.customer_id
      AND l.order_id = v_row.order_id AND l.type = 'USE';
    IF v_point_used > 0 THEN
        v_reverse := public.member_point_apply(p_tenant_id, v_row.customer_id, v_row.order_id,
            'REFUND_REVERSE', v_point_used, NULL, v_refund_no, v_audit_by);
        IF COALESCE(v_reverse->>'ok', 'false') <> 'true' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'LEDGER_REVERSE_FAILED', 'message', '积分回退失败');
        END IF;
    END IF;

    SELECT -COALESCE(SUM(l.amount_cents), 0) INTO v_wallet_used
    FROM cbos.member_wallet_ledger AS l
    WHERE l.tenant_id = p_tenant_id AND l.customer_id = v_row.customer_id
      AND l.order_id = v_row.order_id AND l.type = 'CONSUME';
    IF v_wallet_used > 0 THEN
        v_reverse := public.member_wallet_apply(p_tenant_id, v_row.customer_id, v_row.order_id,
            'REVERSE', v_wallet_used, 0, v_refund_no, v_audit_by);
        IF COALESCE(v_reverse->>'ok', 'false') <> 'true' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'LEDGER_REVERSE_FAILED', 'message', '储值回退失败');
        END IF;
    END IF;

    v_after_diff := jsonb_build_object(
        'status', 1, 'refundNo', v_refund_no, 'auditBy', v_audit_by,
        'growthReverse', v_growth_used, 'pointReverse', v_point_used, 'walletReverseCents', v_wallet_used
    );
    UPDATE cbos.after_sale_order AS a
       SET status = 1, audit_by = v_audit_by, refund_no = v_refund_no, audited_at = NOW(), updated_at = NOW(),
           audit_diff_json = jsonb_build_object('before', v_before_diff, 'after', v_after_diff)
     WHERE a.id = v_id AND a.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'status', 1, 'refundNo', v_refund_no,
        'growthReverse', v_growth_used, 'pointReverse', v_point_used, 'walletReverseCents', v_wallet_used,
        'isIdempotent', false
    ));
END;
$$;

REVOKE ALL ON FUNCTION public.after_sale_audit(bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.after_sale_audit(bigint, jsonb) TO service_role;
