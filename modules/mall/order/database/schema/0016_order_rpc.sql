-- ============================================================================
-- 0016_order_rpc：订单履约域 RPC（创建 / 查询 / 状态机）
--
-- 说明：订单创建经同库 RPC 调用 product 库存扣减、scene 场景价与 agent 范围校验，状态机联动库存回滚与佣金作废。
-- 幂等与安全：全部 IF NOT EXISTS；RLS 策略以 DROP POLICY IF EXISTS 后重建。
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 订单联动：创建（金额重算 + 场景价 + 代理商范围 + 库存扣减 + 佣金记录）、查询与状态机
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.order_create(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order_no TEXT := NULLIF(btrim(COALESCE(p_payload->>'orderNo', '')), '');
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
    v_price BIGINT;
    v_scene_price BIGINT;
    v_quantity INTEGER;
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
        (tenant_id, store_id, order_no, scene_id, agent_id, sharer_id, receiver_name, receiver_phone, receiver_addr, remark)
    VALUES (p_tenant_id, v_store_id, v_order_no, v_scene_id, v_agent_id, v_sharer_id,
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
        v_total := v_total + v_price * v_quantity;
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

    UPDATE cbos.orders AS o SET total_amount_cents = v_total WHERE o.id = v_order_id AND o.tenant_id = p_tenant_id;
    IF v_agent_id IS NOT NULL THEN
        INSERT INTO cbos.agent_sales_records
            (tenant_id, agent_id, order_id, order_no, amount_cents, commission_rate, commission_cents)
        VALUES (p_tenant_id, v_agent_id, v_order_id, v_order_no, v_total, v_rate, round(v_total * v_rate)::bigint)
        ON CONFLICT (tenant_id, order_id, agent_id) DO NOTHING;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_order_id, 'orderNo', v_order_no, 'totalAmountCents', v_total::text, 'isIdempotent', false
    ));
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', v_error_code, 'message', SQLERRM);
END;
$$;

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
    v_agent_id BIGINT := NULLIF(p_query->>'agentId', '')::bigint;
    v_scene_id BIGINT := NULLIF(p_query->>'sceneId', '')::bigint;
    v_keyword TEXT := btrim(COALESCE(p_query->>'keyword', ''));
    v_result jsonb;
BEGIN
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
                'totalAmountCents', o.total_amount_cents,
                'paidAmountCents', o.paid_amount_cents,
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
        'totalAmountCents', o.total_amount_cents,
        'paidAmountCents', o.paid_amount_cents,
        'status', o.status,
        'receiverName', o.receiver_name,
        'receiverPhone', o.receiver_phone,
        'receiverAddr', o.receiver_addr,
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
        v_rollback := public.inventory_stock_rollback(
            p_tenant_id, v_order.order_no,
            CASE WHEN p_status = 7 THEN 'CANCEL_RESTORE' ELSE 'REFUND_RESTORE' END
        );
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

-- 发货：仅待发货订单可发货并写 shipped_at；已发货且已有发货时间视为幂等成功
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

-- 导出：按列表筛选返回脱敏订单摘要（最多 1000 条）并写入导出审计（不落关键词原文）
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
REVOKE ALL ON FUNCTION public.order_create (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.order_list (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.order_get (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.order_transition (bigint, bigint, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.order_ship (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.order_export (bigint, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.order_create (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.order_list (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.order_get (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.order_transition (bigint, bigint, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.order_ship (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.order_export (bigint, jsonb, text) TO service_role;
