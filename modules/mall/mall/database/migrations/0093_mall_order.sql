-- ============================================================================
-- 0042_mall_order：商城 6.2 订单增量与结算重算
-- 约定：orders 沿用七态状态机，新增 channel/fulfillment_type/address_snapshot/freight_fee_cents/goods_amount_cents；
--       金额一律服务端重算，购物车仅本地缓存不落库；运费按默认启用模板计算。
-- 安全：收货地址快照属个人信息，仅在商城订单写入；全部函数 SECURITY DEFINER + 固定 search_path + 仅授 service_role。
-- 幂等：DDL 全部幂等，order_create 仍以 (tenant_id, order_no) 承担下单幂等。
-- ============================================================================

ALTER TABLE cbos.orders ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'POS';
ALTER TABLE cbos.orders ADD COLUMN IF NOT EXISTS fulfillment_type TEXT NULL;
ALTER TABLE cbos.orders ADD COLUMN IF NOT EXISTS address_snapshot JSONB NULL;
ALTER TABLE cbos.orders ADD COLUMN IF NOT EXISTS freight_fee_cents BIGINT NOT NULL DEFAULT 0;
ALTER TABLE cbos.orders ADD COLUMN IF NOT EXISTS goods_amount_cents BIGINT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_orders_channel ON cbos.orders (tenant_id, channel, created_at DESC);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_orders_channel') THEN
        ALTER TABLE cbos.orders ADD CONSTRAINT ck_orders_channel CHECK (channel IN ('POS', 'DELIVERY', 'MALL'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_orders_fulfillment') THEN
        ALTER TABLE cbos.orders ADD CONSTRAINT ck_orders_fulfillment CHECK (fulfillment_type IS NULL OR fulfillment_type = 'express');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_orders_address_snapshot') THEN
        ALTER TABLE cbos.orders ADD CONSTRAINT ck_orders_address_snapshot CHECK (address_snapshot IS NULL OR jsonb_typeof(address_snapshot) = 'object');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_orders_amount_parts') THEN
        ALTER TABLE cbos.orders ADD CONSTRAINT ck_orders_amount_parts CHECK (freight_fee_cents >= 0 AND goods_amount_cents >= 0);
    END IF;
END $$;

-- 服务端运费重算：与 modules/mall/freight.ts 同口径；无默认模板视为免运费，按地区不可配送返回 NULL
CREATE OR REPLACE FUNCTION public._mall_freight_calculate(
    p_tenant_id bigint,
    p_region text,
    p_goods_amount_cents bigint
)
RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_rule jsonb;
    v_kind text;
    v_base bigint;
    v_threshold bigint;
    v_regions jsonb;
    v_region text := btrim(COALESCE(p_region, ''));
BEGIN
    IF p_goods_amount_cents IS NULL OR p_goods_amount_cents < 0 THEN
        RETURN NULL;
    END IF;
    SELECT t.rule_json INTO v_rule
    FROM cbos.mall_freight_template AS t
    WHERE t.tenant_id = p_tenant_id AND t.status = 1 AND t.is_default
    ORDER BY t.id DESC LIMIT 1;
    IF NOT FOUND THEN
        RETURN 0;
    END IF;
    v_kind := COALESCE(NULLIF(btrim(v_rule->>'kind'), ''), 'FIXED');
    v_base := COALESCE(NULLIF(v_rule->>'baseFeeCents', '')::bigint, 0);
    v_threshold := NULLIF(v_rule->>'freeThresholdCents', '')::bigint;
    IF v_kind NOT IN ('FIXED', 'REGION') OR v_base < 0 OR v_base > 1000000000 THEN
        RETURN NULL;
    END IF;
    IF v_kind = 'REGION' THEN
        v_regions := v_rule->'regions';
        IF jsonb_typeof(v_regions) <> 'array' OR NOT (v_regions ? v_region) THEN
            RETURN NULL;
        END IF;
    END IF;
    IF v_threshold IS NOT NULL AND v_threshold > 0 AND p_goods_amount_cents >= v_threshold THEN
        RETURN 0;
    END IF;
    RETURN v_base;
END;
$$;

REVOKE ALL ON FUNCTION public._mall_freight_calculate(bigint, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._mall_freight_calculate(bigint, text, bigint) TO service_role;

-- 商城结算试算：服务端重算商品价格、门店库存与运费，不写库，不返回编码与成本
CREATE OR REPLACE FUNCTION public.mall_checkout_preview(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_customer_id BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_address_id BIGINT := NULLIF(p_payload->>'addressId', '')::bigint;
    v_address JSONB := p_payload->'address';
    v_address_snapshot JSONB;
    v_region TEXT;
    v_store_id BIGINT;
    v_scene_id BIGINT := NULLIF(p_payload->>'sceneId', '')::bigint;
    v_items JSONB := p_payload->'items';
    v_item JSONB;
    v_sku jsonb;
    v_preview_items JSONB := '[]'::jsonb;
    v_mall_visible BOOLEAN;
    v_stock INTEGER;
    v_quantity INTEGER;
    v_price BIGINT;
    v_scene_price BIGINT;
    v_goods BIGINT := 0;
    v_freight BIGINT;
BEGIN
    IF v_customer_id IS NULL OR v_customer_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '顾客标识不合法');
    END IF;
    IF v_address_id IS NOT NULL THEN
        SELECT jsonb_build_object(
                   'receiver', a.receiver, 'phone', a.phone,
                   'region', a.region, 'detail', a.detail
               ) INTO v_address_snapshot
        FROM cbos.customer_address AS a
        WHERE a.tenant_id = p_tenant_id AND a.customer_id = v_customer_id AND a.id = v_address_id
        LIMIT 1;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'ADDRESS_NOT_FOUND', 'message', '收货地址不存在或不属于当前顾客');
        END IF;
    ELSE
        IF jsonb_typeof(v_address) <> 'object'
           OR btrim(COALESCE(v_address->>'receiver', '')) = ''
           OR char_length(btrim(COALESCE(v_address->>'receiver', ''))) > 64
           OR COALESCE(v_address->>'phone', '') !~ '^[0-9+\- ]{5,32}$'
           OR char_length(COALESCE(v_address->>'region', '')) > 128
           OR btrim(COALESCE(v_address->>'detail', '')) = ''
           OR char_length(btrim(COALESCE(v_address->>'detail', ''))) > 256 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '收货地址不合法');
        END IF;
        v_address_snapshot := jsonb_build_object(
            'receiver', btrim(v_address->>'receiver'),
            'phone', btrim(v_address->>'phone'),
            'region', btrim(COALESCE(v_address->>'region', '')),
            'detail', btrim(v_address->>'detail')
        );
    END IF;
    v_region := v_address_snapshot->>'region';

    v_store_id := public._inventory_resolve_store_id(p_tenant_id, NULLIF(p_payload->>'storeId', '')::bigint);
    IF v_store_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'STORE_NOT_FOUND', 'message', '门店不存在或未启用');
    END IF;

    IF v_items IS NULL OR jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) = 0
       OR jsonb_array_length(v_items) > 50 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '购物车商品数量不合法');
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(v_items) LOOP
        v_quantity := COALESCE(NULLIF(v_item->>'quantity', '')::integer, 0);
        IF v_quantity IS NULL OR v_quantity <= 0 OR v_quantity > 999 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '购买数量必须大于 0');
        END IF;
        v_sku := public.product_sku_resolve_for_order(
            p_tenant_id, NULLIF(v_item->>'skuId', '')::bigint
        );
        IF v_sku IS NULL THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '部分商品或 SKU 不存在');
        END IF;
        IF (v_sku->>'skuStatus')::integer <> 1 OR (v_sku->>'spuStatus')::integer <> 1 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'PRODUCT_NOT_AVAILABLE', 'message', '部分商品已下架');
        END IF;
        SELECT p.mall_visible INTO v_mall_visible
        FROM cbos.products AS p
        WHERE p.tenant_id = p_tenant_id AND p.id = (v_sku->>'spuId')::bigint LIMIT 1;
        IF NOT FOUND OR NOT COALESCE(v_mall_visible, false) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'PRODUCT_NOT_AVAILABLE', 'message', '部分商品未在商城上架');
        END IF;
        v_price := (v_sku->>'priceCents')::bigint;
        IF v_scene_id IS NOT NULL THEN
            SELECT sp.price_cents INTO v_scene_price FROM cbos.scene_products AS sp
            WHERE sp.tenant_id = p_tenant_id AND sp.scene_id = v_scene_id AND sp.spu_id = (v_sku->>'spuId')::bigint LIMIT 1;
            IF FOUND THEN v_price := v_scene_price; END IF;
        END IF;
        SELECT s.stock_qty INTO v_stock
        FROM cbos.sku_store_stock AS s
        WHERE s.tenant_id = p_tenant_id AND s.store_id = v_store_id AND s.sku_id = (v_sku->>'id')::bigint LIMIT 1;
        IF NOT FOUND OR COALESCE(v_stock, 0) < v_quantity THEN
            RETURN jsonb_build_object('ok', false, 'code', 'STOCK_INSUFFICIENT', 'message', '部分商品库存不足');
        END IF;
        v_goods := v_goods + v_price * v_quantity;
        v_preview_items := v_preview_items || jsonb_build_array(jsonb_build_object(
            'spuId', (v_sku->>'spuId')::bigint,
            'skuId', (v_sku->>'id')::bigint,
            'spuTitle', v_sku->>'title',
            'skuName', v_sku->>'specName',
            'priceCents', v_price,
            'quantity', v_quantity,
            'totalCents', v_price * v_quantity,
            'stock', COALESCE(v_stock, 0)
        ));
    END LOOP;

    v_freight := public._mall_freight_calculate(p_tenant_id, v_region, v_goods);
    IF v_freight IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_DELIVERABLE', 'message', '当前收货地区不可配送');
    END IF;

    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'storeId', v_store_id,
        'channel', 'MALL',
        'fulfillmentType', 'express',
        'items', v_preview_items,
        'goodsAmountCents', v_goods,
        'freightFeeCents', v_freight,
        'payableAmountCents', v_goods + v_freight,
        'addressSnapshot', v_address_snapshot
    ));
END;
$$;

REVOKE ALL ON FUNCTION public.mall_checkout_preview(bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mall_checkout_preview(bigint, jsonb) TO service_role;

-- 订单创建：扩展商城渠道语义与服务端运费重算，门店渠道保持原有口径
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
        (tenant_id, store_id, order_no, channel, fulfillment_type, address_snapshot,
         scene_id, agent_id, sharer_id, receiver_name, receiver_phone, receiver_addr, remark)
    VALUES (p_tenant_id, v_store_id, v_order_no, v_channel,
            CASE WHEN v_channel = 'MALL' THEN 'express' ELSE NULL END,
            CASE WHEN v_channel = 'MALL' THEN v_address_snapshot ELSE NULL END,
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
        -- 价格重算：场景价优先
        v_price := (v_sku->>'priceCents')::bigint;
        IF v_scene_id IS NOT NULL THEN
            SELECT sp.price_cents INTO v_scene_price FROM cbos.scene_products AS sp
            WHERE sp.tenant_id = p_tenant_id AND sp.scene_id = v_scene_id AND sp.spu_id = (v_sku->>'spuId')::bigint LIMIT 1;
            IF FOUND THEN v_price := v_scene_price; END IF;
        END IF;
        -- 代理商商品范围校验：配置过范围时商品必须在范围内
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
