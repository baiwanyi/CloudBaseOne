-- ============================================================================
-- 0018_inventory_stock_rpc：库存域 RPC（门店解析/列表、库存读取、入库、盘点调整、扣减、回补、回滚、流水、预警）
-- 复用约定：云函数经 RdbService.rpc 调用；p_tenant_id 由服务端身份推导，禁止客户端传入。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；p_store_id 为空时解析租户默认启用门店。
-- 幂等：扣减与回补以 (tenant_id, ref_id, type, sku_id) 唯一索引幂等；入库同事务算移动加权成本、写流水并解决 OPEN 预警。
-- ============================================================================

-- 解析门店：显式传入时须属于租户且启用；为空时取租户最早启用门店
CREATE OR REPLACE FUNCTION public._inventory_resolve_store_id(p_tenant_id bigint, p_store_id bigint)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT s.id
    FROM cbos.store AS s
    WHERE s.tenant_id = p_tenant_id
      AND s.status = 1
      AND (p_store_id IS NULL OR s.id = p_store_id)
    ORDER BY s.id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.inventory_store_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE(jsonb_agg(jsonb_build_object(
        'id', s.id, 'code', s.code, 'name', s.name, 'address', s.address,
        'phone', s.phone, 'businessHours', s.business_hours, 'status', s.status,
        'createdAt', to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY s.id), '[]'::jsonb))
    FROM cbos.store AS s
    WHERE s.tenant_id = p_tenant_id
$$;

CREATE OR REPLACE FUNCTION public.inventory_stock_get(p_tenant_id bigint, p_store_id bigint, p_sku_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_store bigint := public._inventory_resolve_store_id(p_tenant_id, p_store_id);
BEGIN
    IF v_store IS NULL OR p_sku_id IS NULL THEN
        RETURN NULL;
    END IF;
    RETURN (
        SELECT jsonb_build_object(
            'storeId', s.store_id, 'skuId', s.sku_id, 'stockQty', s.stock_qty,
            'version', s.version, 'unitCostCents', s.unit_cost_cents,
            'stockWarningQty', s.stock_warning_qty,
            'updatedAt', to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        )
        FROM cbos.sku_store_stock AS s
        WHERE s.tenant_id = p_tenant_id AND s.store_id = v_store AND s.sku_id = p_sku_id
        LIMIT 1
    );
END;
$$;

-- 入库：数量与进货单价必填，总成本服务端计算；移动加权成本 = (原库存*原成本 + 入库数*进货价) / 新库存，四舍五入到分
CREATE OR REPLACE FUNCTION public.inventory_stock_inbound(
    p_tenant_id bigint,
    p_store_id bigint,
    p_sku_id bigint,
    p_quantity integer,
    p_unit_cost_cents bigint,
    p_supplier text,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_store bigint := public._inventory_resolve_store_id(p_tenant_id, p_store_id);
    v_supplier text := LEFT(NULLIF(btrim(COALESCE(p_supplier, '')), ''), 128);
    v_operator text := LEFT(NULLIF(btrim(COALESCE(p_operator, '')), ''), 128);
    v_before integer := 0;
    v_after integer;
    v_before_cost bigint := 0;
    v_new_cost bigint;
    v_total bigint;
    v_inbound_id bigint;
    v_log_id bigint;
    v_version integer := 1;
    v_resolved integer := 0;
BEGIN
    IF v_store IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'STORE_NOT_FOUND', 'message', '门店不存在或未启用');
    END IF;
    IF p_sku_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM cbos.product_skus AS s WHERE s.tenant_id = p_tenant_id AND s.id = p_sku_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SKU_NOT_FOUND', 'message', 'SKU 不存在');
    END IF;
    IF p_quantity IS NULL OR p_quantity <= 0 OR p_quantity > 100000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_QUANTITY', 'message', '入库数量不合法');
    END IF;
    IF p_unit_cost_cents IS NULL OR p_unit_cost_cents < 0 OR p_unit_cost_cents > 999999999999 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_COST', 'message', '进货单价不合法');
    END IF;
    v_total := p_quantity::bigint * p_unit_cost_cents;
    INSERT INTO cbos.sku_store_stock (tenant_id, store_id, sku_id)
    VALUES (p_tenant_id, v_store, p_sku_id)
    ON CONFLICT (tenant_id, store_id, sku_id) DO NOTHING;
    SELECT s.stock_qty, s.unit_cost_cents, s.version
      INTO v_before, v_before_cost, v_version
    FROM cbos.sku_store_stock AS s
    WHERE s.tenant_id = p_tenant_id AND s.store_id = v_store AND s.sku_id = p_sku_id
    FOR UPDATE;
    v_after := v_before + p_quantity;
    v_new_cost := round(
        (v_before::numeric * v_before_cost + p_quantity::numeric * p_unit_cost_cents) / v_after::numeric
    )::bigint;
    INSERT INTO cbos.stock_inbound
        (tenant_id, store_id, sku_id, quantity, unit_cost_cents, total_cost_cents, supplier, operator_id)
    VALUES
        (p_tenant_id, v_store, p_sku_id, p_quantity, p_unit_cost_cents, v_total, v_supplier, v_operator)
    RETURNING id INTO v_inbound_id;
    UPDATE cbos.sku_store_stock AS s
    SET stock_qty = v_after, version = s.version + 1, unit_cost_cents = v_new_cost, updated_at = NOW()
    WHERE s.tenant_id = p_tenant_id AND s.store_id = v_store AND s.sku_id = p_sku_id;
    INSERT INTO cbos.stock_log
        (tenant_id, store_id, sku_id, before_qty, after_qty, change_qty, type, ref_id, remark, operator)
    VALUES
        (p_tenant_id, v_store, p_sku_id, v_before, v_after, p_quantity, 'INBOUND', v_inbound_id::text,
         '入库单价(分): ' || p_unit_cost_cents::text, v_operator)
    RETURNING id INTO v_log_id;
    UPDATE cbos.stock_alert AS a
    SET status = 'RESOLVED', resolved_at = NOW()
    WHERE a.tenant_id = p_tenant_id AND a.store_id = v_store AND a.sku_id = p_sku_id AND a.status = 'OPEN';
    GET DIAGNOSTICS v_resolved = ROW_COUNT;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'inboundId', v_inbound_id, 'logId', v_log_id, 'storeId', v_store, 'skuId', p_sku_id,
        'beforeQty', v_before, 'stockQty', v_after, 'unitCostCents', v_new_cost,
        'totalCostCents', v_total, 'version', v_version + 1, 'resolvedAlerts', v_resolved
    ));
END;
$$;

-- 盘点调整：直接设定库存并写 STOCKTAKE_DIFF 差异流水；原因必填；低于预警同步 OPEN 预警
CREATE OR REPLACE FUNCTION public.inventory_stock_adjust(
    p_tenant_id bigint,
    p_store_id bigint,
    p_sku_id bigint,
    p_stock_qty integer,
    p_reason text,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_store bigint := public._inventory_resolve_store_id(p_tenant_id, p_store_id);
    v_reason text := LEFT(NULLIF(btrim(COALESCE(p_reason, '')), ''), 256);
    v_operator text := LEFT(NULLIF(btrim(COALESCE(p_operator, '')), ''), 128);
    v_before integer;
    v_version integer;
    v_warning integer;
    v_after integer;
    v_log_id bigint;
    v_alert_status text := 'NONE';
    v_alert_rows integer := 0;
BEGIN
    IF v_store IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'STORE_NOT_FOUND', 'message', '门店不存在或未启用');
    END IF;
    IF p_sku_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM cbos.product_skus AS s WHERE s.tenant_id = p_tenant_id AND s.id = p_sku_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SKU_NOT_FOUND', 'message', 'SKU 不存在');
    END IF;
    IF p_stock_qty IS NULL OR p_stock_qty < 0 OR p_stock_qty > 10000000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_QUANTITY', 'message', '库存数量不合法');
    END IF;
    IF v_reason IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REASON_REQUIRED', 'message', '调整原因不能为空');
    END IF;
    INSERT INTO cbos.sku_store_stock (tenant_id, store_id, sku_id)
    VALUES (p_tenant_id, v_store, p_sku_id)
    ON CONFLICT (tenant_id, store_id, sku_id) DO NOTHING;
    SELECT s.stock_qty, s.version, s.stock_warning_qty INTO v_before, v_version, v_warning
    FROM cbos.sku_store_stock AS s
    WHERE s.tenant_id = p_tenant_id AND s.store_id = v_store AND s.sku_id = p_sku_id
    FOR UPDATE;
    v_after := p_stock_qty;
    IF v_before = v_after THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'storeId', v_store, 'skuId', p_sku_id, 'beforeQty', v_before, 'stockQty', v_after,
            'changeQty', 0, 'version', v_version, 'isChanged', false, 'alertStatus', 'NONE'
        ));
    END IF;
    UPDATE cbos.sku_store_stock AS s
    SET stock_qty = v_after, version = s.version + 1, updated_at = NOW()
    WHERE s.tenant_id = p_tenant_id AND s.store_id = v_store AND s.sku_id = p_sku_id;
    INSERT INTO cbos.stock_log
        (tenant_id, store_id, sku_id, before_qty, after_qty, change_qty, type, ref_id, remark, operator)
    VALUES
        (p_tenant_id, v_store, p_sku_id, v_before, v_after, v_after - v_before, 'STOCKTAKE_DIFF', NULL, v_reason, v_operator)
    RETURNING id INTO v_log_id;
    IF v_warning > 0 AND v_after <= v_warning THEN
        INSERT INTO cbos.stock_alert (tenant_id, store_id, sku_id, alert_type, current_qty, warning_qty, suggest_qty)
        VALUES (
            p_tenant_id, v_store, p_sku_id,
            CASE WHEN v_after = 0 THEN 'OUT_OF_STOCK' ELSE 'LOW_STOCK' END,
            v_after, v_warning, GREATEST(v_warning * 2 - v_after, 0)
        )
        ON CONFLICT (tenant_id, store_id, sku_id) WHERE status = 'OPEN'
        DO UPDATE SET
            current_qty = EXCLUDED.current_qty,
            warning_qty = EXCLUDED.warning_qty,
            suggest_qty = EXCLUDED.suggest_qty;
        v_alert_status := 'OPEN';
    ELSIF v_warning > 0 THEN
        UPDATE cbos.stock_alert AS a SET status = 'RESOLVED', resolved_at = NOW()
        WHERE a.tenant_id = p_tenant_id AND a.store_id = v_store AND a.sku_id = p_sku_id AND a.status = 'OPEN';
        GET DIAGNOSTICS v_alert_rows = ROW_COUNT;
        IF v_alert_rows > 0 THEN
            v_alert_status := 'RESOLVED';
        END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'storeId', v_store, 'skuId', p_sku_id, 'beforeQty', v_before, 'stockQty', v_after,
        'changeQty', v_after - v_before, 'logId', v_log_id, 'version', v_version + 1,
        'isChanged', true, 'alertStatus', v_alert_status
    ));
END;
$$;

-- 扣减：按 ref_id 幂等 CAS 扣减，库存不足拒绝；扣减后低于预警生成 OPEN 预警
CREATE OR REPLACE FUNCTION public.inventory_stock_deduct(
    p_tenant_id bigint,
    p_store_id bigint,
    p_sku_id bigint,
    p_quantity integer,
    p_ref_id text,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_store bigint := public._inventory_resolve_store_id(p_tenant_id, p_store_id);
    v_ref text := LEFT(NULLIF(btrim(COALESCE(p_ref_id, '')), ''), 64);
    v_operator text := LEFT(NULLIF(btrim(COALESCE(p_operator, '')), ''), 128);
    v_row cbos.sku_store_stock%ROWTYPE;
    v_existing cbos.stock_log%ROWTYPE;
    v_after integer;
    v_log_id bigint;
    v_alert_status text := 'NONE';
    v_alert_rows integer := 0;
BEGIN
    IF v_store IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'STORE_NOT_FOUND', 'message', '门店不存在或未启用');
    END IF;
    IF p_sku_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM cbos.product_skus AS s WHERE s.tenant_id = p_tenant_id AND s.id = p_sku_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SKU_NOT_FOUND', 'message', 'SKU 不存在');
    END IF;
    IF p_quantity IS NULL OR p_quantity <= 0 OR p_quantity > 100000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_QUANTITY', 'message', '扣减数量不合法');
    END IF;
    IF v_ref IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '关联单号不能为空');
    END IF;
    SELECT * INTO v_existing FROM cbos.stock_log AS l
    WHERE l.tenant_id = p_tenant_id AND l.ref_id = v_ref AND l.type = 'SALE_DEDUCT' AND l.sku_id = p_sku_id
    LIMIT 1;
    IF FOUND THEN
        SELECT * INTO v_row FROM cbos.sku_store_stock AS s
        WHERE s.tenant_id = p_tenant_id AND s.store_id = v_existing.store_id AND s.sku_id = p_sku_id;
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'isIdempotent', true, 'storeId', v_existing.store_id, 'skuId', p_sku_id,
            'beforeQty', v_existing.before_qty, 'stockQty', v_existing.after_qty,
            'changeQty', v_existing.change_qty, 'logId', v_existing.id,
            'version', COALESCE(v_row.version, 0), 'alertStatus', 'NONE'
        ));
    END IF;
    SELECT * INTO v_row FROM cbos.sku_store_stock AS s
    WHERE s.tenant_id = p_tenant_id AND s.store_id = v_store AND s.sku_id = p_sku_id
    FOR UPDATE;
    IF NOT FOUND OR v_row.stock_qty < p_quantity THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INSUFFICIENT_STOCK', 'message', '库存不足');
    END IF;
    v_after := v_row.stock_qty - p_quantity;
    UPDATE cbos.sku_store_stock AS s
    SET stock_qty = v_after, version = s.version + 1, updated_at = NOW()
    WHERE s.tenant_id = p_tenant_id AND s.store_id = v_store AND s.sku_id = p_sku_id;
    INSERT INTO cbos.stock_log
        (tenant_id, store_id, sku_id, before_qty, after_qty, change_qty, type, ref_id, remark, operator)
    VALUES
        (p_tenant_id, v_store, p_sku_id, v_row.stock_qty, v_after, -p_quantity, 'SALE_DEDUCT', v_ref, NULL, v_operator)
    RETURNING id INTO v_log_id;
    IF v_row.stock_warning_qty > 0 AND v_after <= v_row.stock_warning_qty THEN
        INSERT INTO cbos.stock_alert (tenant_id, store_id, sku_id, alert_type, current_qty, warning_qty, suggest_qty)
        VALUES (
            p_tenant_id, v_store, p_sku_id,
            CASE WHEN v_after = 0 THEN 'OUT_OF_STOCK' ELSE 'LOW_STOCK' END,
            v_after, v_row.stock_warning_qty, GREATEST(v_row.stock_warning_qty * 2 - v_after, 0)
        )
        ON CONFLICT (tenant_id, store_id, sku_id) WHERE status = 'OPEN' DO NOTHING;
        GET DIAGNOSTICS v_alert_rows = ROW_COUNT;
        IF v_alert_rows > 0 THEN
            v_alert_status := 'OPEN';
        END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'isIdempotent', false, 'storeId', v_store, 'skuId', p_sku_id,
        'beforeQty', v_row.stock_qty, 'stockQty', v_after, 'changeQty', -p_quantity,
        'logId', v_log_id, 'version', v_row.version + 1, 'alertStatus', v_alert_status
    ));
END;
$$;

-- 回补：退款回仓或取消回补，按 ref_id+type 幂等，库存回加并写流水
CREATE OR REPLACE FUNCTION public.inventory_stock_restore(
    p_tenant_id bigint,
    p_store_id bigint,
    p_sku_id bigint,
    p_quantity integer,
    p_type text,
    p_ref_id text,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_store bigint := public._inventory_resolve_store_id(p_tenant_id, p_store_id);
    v_ref text := LEFT(NULLIF(btrim(COALESCE(p_ref_id, '')), ''), 64);
    v_operator text := LEFT(NULLIF(btrim(COALESCE(p_operator, '')), ''), 128);
    v_row cbos.sku_store_stock%ROWTYPE;
    v_existing cbos.stock_log%ROWTYPE;
    v_after integer;
    v_log_id bigint;
BEGIN
    IF p_type IS NULL OR p_type NOT IN ('REFUND_RESTORE', 'CANCEL_RESTORE') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TYPE', 'message', '回补类型不合法');
    END IF;
    IF v_store IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'STORE_NOT_FOUND', 'message', '门店不存在或未启用');
    END IF;
    IF p_sku_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM cbos.product_skus AS s WHERE s.tenant_id = p_tenant_id AND s.id = p_sku_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SKU_NOT_FOUND', 'message', 'SKU 不存在');
    END IF;
    IF p_quantity IS NULL OR p_quantity <= 0 OR p_quantity > 100000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_QUANTITY', 'message', '回补数量不合法');
    END IF;
    IF v_ref IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '关联单号不能为空');
    END IF;
    SELECT * INTO v_existing FROM cbos.stock_log AS l
    WHERE l.tenant_id = p_tenant_id AND l.ref_id = v_ref AND l.type = p_type AND l.sku_id = p_sku_id
    LIMIT 1;
    IF FOUND THEN
        SELECT * INTO v_row FROM cbos.sku_store_stock AS s
        WHERE s.tenant_id = p_tenant_id AND s.store_id = v_existing.store_id AND s.sku_id = p_sku_id;
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'isIdempotent', true, 'storeId', v_existing.store_id, 'skuId', p_sku_id,
            'beforeQty', v_existing.before_qty, 'stockQty', v_existing.after_qty,
            'logId', v_existing.id, 'version', COALESCE(v_row.version, 0)
        ));
    END IF;
    INSERT INTO cbos.sku_store_stock (tenant_id, store_id, sku_id)
    VALUES (p_tenant_id, v_store, p_sku_id)
    ON CONFLICT (tenant_id, store_id, sku_id) DO NOTHING;
    SELECT * INTO v_row FROM cbos.sku_store_stock AS s
    WHERE s.tenant_id = p_tenant_id AND s.store_id = v_store AND s.sku_id = p_sku_id
    FOR UPDATE;
    v_after := v_row.stock_qty + p_quantity;
    UPDATE cbos.sku_store_stock AS s
    SET stock_qty = v_after, version = s.version + 1, updated_at = NOW()
    WHERE s.tenant_id = p_tenant_id AND s.store_id = v_store AND s.sku_id = p_sku_id;
    INSERT INTO cbos.stock_log
        (tenant_id, store_id, sku_id, before_qty, after_qty, change_qty, type, ref_id, remark, operator)
    VALUES
        (p_tenant_id, v_store, p_sku_id, v_row.stock_qty, v_after, p_quantity, p_type, v_ref,
         CASE WHEN p_type = 'REFUND_RESTORE' THEN '退款回仓' ELSE '取消回补' END, v_operator)
    RETURNING id INTO v_log_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'isIdempotent', false, 'storeId', v_store, 'skuId', p_sku_id,
        'beforeQty', v_row.stock_qty, 'stockQty', v_after, 'changeQty', p_quantity,
        'logId', v_log_id, 'version', v_row.version + 1
    ));
END;
$$;

-- 回滚：按 ref_id 重放所有 SALE_DEDUCT 流水并回补，ref_id+回补类型幂等
CREATE OR REPLACE FUNCTION public.inventory_stock_rollback(p_tenant_id bigint, p_ref_id text, p_type text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_ref text := LEFT(NULLIF(btrim(COALESCE(p_ref_id, '')), ''), 64);
    v_deduct cbos.stock_log%ROWTYPE;
    v_row cbos.sku_store_stock%ROWTYPE;
    v_existing cbos.stock_log%ROWTYPE;
    v_log_id bigint;
    v_qty integer;
    v_count integer := 0;
    v_restored integer := 0;
    v_items jsonb := '[]'::jsonb;
BEGIN
    IF p_type IS NULL OR p_type NOT IN ('REFUND_RESTORE', 'CANCEL_RESTORE') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TYPE', 'message', '回补类型不合法');
    END IF;
    IF v_ref IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '关联单号不能为空');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.stock_log AS l
        WHERE l.tenant_id = p_tenant_id AND l.ref_id = v_ref AND l.type = 'SALE_DEDUCT'
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '未找到关联的出库记录');
    END IF;
    FOR v_deduct IN
        SELECT * FROM cbos.stock_log AS l
        WHERE l.tenant_id = p_tenant_id AND l.ref_id = v_ref AND l.type = 'SALE_DEDUCT'
        ORDER BY l.sku_id
    LOOP
        v_count := v_count + 1;
        v_qty := abs(v_deduct.change_qty);
        SELECT * INTO v_existing FROM cbos.stock_log AS l
        WHERE l.tenant_id = p_tenant_id AND l.ref_id = v_ref AND l.type = p_type AND l.sku_id = v_deduct.sku_id
        LIMIT 1;
        IF FOUND THEN
            CONTINUE;
        END IF;
        SELECT * INTO v_row FROM cbos.sku_store_stock AS s
        WHERE s.tenant_id = p_tenant_id AND s.store_id = v_deduct.store_id AND s.sku_id = v_deduct.sku_id
        FOR UPDATE;
        IF NOT FOUND THEN
            CONTINUE;
        END IF;
        INSERT INTO cbos.stock_log
            (tenant_id, store_id, sku_id, before_qty, after_qty, change_qty, type, ref_id, remark, operator)
        VALUES
            (p_tenant_id, v_deduct.store_id, v_deduct.sku_id, v_row.stock_qty, v_row.stock_qty + v_qty, v_qty,
             p_type, v_ref, CASE WHEN p_type = 'REFUND_RESTORE' THEN '退款回仓' ELSE '取消回补' END, 'system')
        RETURNING id INTO v_log_id;
        UPDATE cbos.sku_store_stock AS s
        SET stock_qty = v_row.stock_qty + v_qty, version = s.version + 1, updated_at = NOW()
        WHERE s.tenant_id = p_tenant_id AND s.store_id = v_deduct.store_id AND s.sku_id = v_deduct.sku_id;
        v_restored := v_restored + 1;
        v_items := v_items || jsonb_build_array(jsonb_build_object(
            'skuId', v_deduct.sku_id, 'beforeQty', v_row.stock_qty, 'afterQty', v_row.stock_qty + v_qty, 'logId', v_log_id
        ));
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'refId', v_ref, 'type', p_type, 'deductCount', v_count, 'restoredCount', v_restored,
        'items', v_items, 'isIdempotent', v_restored = 0
    ));
END;
$$;

-- 库存流水分页：按门店/ SKU/类型筛选，未传 storeId 时默认租户默认启用门店
CREATE OR REPLACE FUNCTION public.inventory_stock_logs(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_page integer := GREATEST(COALESCE(NULLIF(p_query->>'page', '')::integer, 1), 1);
    v_page_size integer := LEAST(GREATEST(COALESCE(NULLIF(p_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset integer := (v_page - 1) * v_page_size;
    v_store bigint := COALESCE(NULLIF(p_query->>'storeId', '')::bigint, public._inventory_resolve_store_id(p_tenant_id, NULL));
    v_sku bigint := NULLIF(p_query->>'skuId', '')::bigint;
    v_type text := NULLIF(p_query->>'type', '');
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT l.* FROM cbos.stock_log AS l
        WHERE l.tenant_id = p_tenant_id
          AND (v_store IS NULL OR l.store_id = v_store)
          AND (v_sku IS NULL OR l.sku_id = v_sku)
          AND (v_type IS NULL OR l.type = v_type)
    ), paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id', l.id, 'storeId', l.store_id, 'skuId', l.sku_id,
            'beforeQty', l.before_qty, 'afterQty', l.after_qty, 'changeQty', l.change_qty,
            'type', l.type, 'refId', l.ref_id, 'remark', l.remark, 'operator', l.operator,
            'createdAt', to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY l.created_at DESC, l.id DESC) FROM paged AS l), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

-- 库存预警分页：按门店/SKU/状态筛选
CREATE OR REPLACE FUNCTION public.inventory_stock_alerts(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_page integer := GREATEST(COALESCE(NULLIF(p_query->>'page', '')::integer, 1), 1);
    v_page_size integer := LEAST(GREATEST(COALESCE(NULLIF(p_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset integer := (v_page - 1) * v_page_size;
    v_store bigint := COALESCE(NULLIF(p_query->>'storeId', '')::bigint, public._inventory_resolve_store_id(p_tenant_id, NULL));
    v_sku bigint := NULLIF(p_query->>'skuId', '')::bigint;
    v_status text := NULLIF(p_query->>'status', '');
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT a.* FROM cbos.stock_alert AS a
        WHERE a.tenant_id = p_tenant_id
          AND (v_store IS NULL OR a.store_id = v_store)
          AND (v_sku IS NULL OR a.sku_id = v_sku)
          AND (v_status IS NULL OR a.status = v_status)
    ), paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id', a.id, 'storeId', a.store_id, 'skuId', a.sku_id, 'alertType', a.alert_type,
            'currentQty', a.current_qty, 'warningQty', a.warning_qty, 'suggestQty', a.suggest_qty,
            'status', a.status,
            'resolvedAt', to_char(a.resolved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'createdAt', to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY a.created_at DESC, a.id DESC) FROM paged AS a), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
REVOKE ALL ON FUNCTION public._inventory_resolve_store_id (bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.inventory_store_list (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.inventory_stock_get (bigint, bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.inventory_stock_inbound (bigint, bigint, bigint, integer, bigint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.inventory_stock_adjust (bigint, bigint, bigint, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.inventory_stock_deduct (bigint, bigint, bigint, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.inventory_stock_restore (bigint, bigint, bigint, integer, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.inventory_stock_rollback (bigint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.inventory_stock_logs (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.inventory_stock_alerts (bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._inventory_resolve_store_id (bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_store_list (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_stock_get (bigint, bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_stock_inbound (bigint, bigint, bigint, integer, bigint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_stock_adjust (bigint, bigint, bigint, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_stock_deduct (bigint, bigint, bigint, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_stock_restore (bigint, bigint, bigint, integer, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_stock_rollback (bigint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_stock_logs (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_stock_alerts (bigint, jsonb) TO service_role;
