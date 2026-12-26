-- ============================================================================
-- 0049_promotion_rpc：营销活动保存/列表与优惠叠加服务端重算
-- 约定：基础价 → 满减/满折活动（同类型取最优）→ 券 → 积分（≤ 应付 50%）→ 员工折扣 → 抹零角分，
--       包邮活动单独减免运费；充值赠送活动不参与订单结算。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role；rules_json 白名单校验。
-- 幂等：promotion_apply 以 (tenant_id, order_id, activity_id) 写命中日志，重复请求不重复统计。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.promotion_activity_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_type TEXT := NULLIF(btrim(COALESCE(p_payload->>'type', '')), '');
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_rules JSONB := COALESCE(p_payload->'rules', '{}'::jsonb);
    v_start TIMESTAMPTZ := NULLIF(p_payload->>'startAt', '')::timestamptz;
    v_end TIMESTAMPTZ := NULLIF(p_payload->>'endAt', '')::timestamptz;
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 2);
    v_priority INTEGER := COALESCE(NULLIF(p_payload->>'priority', '')::integer, 0);
    v_key TEXT;
    v_val BIGINT;
BEGIN
    IF v_type IS NULL OR v_type NOT IN ('FULL_REDUCTION', 'FULL_DISCOUNT', 'FREE_SHIPPING', 'RECHARGE_GIFT') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '活动类型不合法');
    END IF;
    IF v_name = '' OR char_length(v_name) > 64 OR v_start IS NULL OR v_end IS NULL OR v_start >= v_end
       OR v_status NOT IN (0, 1, 2, 3, 4) OR v_priority < -1000 OR v_priority > 1000
       OR jsonb_typeof(v_rules) <> 'object' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '活动参数不合法');
    END IF;
    FOR v_key, v_val IN SELECT key, value::text::bigint FROM jsonb_each_text(v_rules) LOOP
        IF v_key NOT IN ('minAmountCents', 'minQuantity', 'discountCents', 'discountRateMilli', 'giftAmountCents') THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '活动规则包含非法字段');
        END IF;
        IF v_val < 0 OR v_val > 1000000000 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '活动规则数值越界');
        END IF;
        IF v_key = 'discountRateMilli' AND (v_val < 1 OR v_val > 999) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '折扣比例须在 1~999 之间');
        END IF;
        IF v_key = 'minQuantity' AND (v_val < 1 OR v_val > 9999) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '件数门槛不合法');
        END IF;
    END LOOP;
    IF v_type = 'FULL_REDUCTION' AND NOT (v_rules ? 'discountCents') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '满减活动缺少减免金额');
    END IF;
    IF v_type = 'FULL_DISCOUNT' AND NOT (v_rules ? 'discountRateMilli') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '满折活动缺少折扣比例');
    END IF;
    IF v_type = 'RECHARGE_GIFT' AND NOT (v_rules ? 'giftAmountCents') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '充值赠送缺少赠送金额');
    END IF;
    IF v_id IS NOT NULL THEN
        UPDATE cbos.promotion_activity AS a
           SET type = v_type, name = v_name, rules_json = v_rules, start_at = v_start,
               end_at = v_end, status = v_status, priority = v_priority, updated_at = NOW()
         WHERE a.id = v_id AND a.tenant_id = p_tenant_id;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '活动不存在');
        END IF;
    ELSE
        INSERT INTO cbos.promotion_activity
            (tenant_id, type, name, rules_json, start_at, end_at, status, priority)
        VALUES (p_tenant_id, v_type, v_name, v_rules, v_start, v_end, v_status, v_priority)
        RETURNING id INTO v_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'name', v_name, 'status', v_status));
EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '同名活动已存在');
END;
$$;

CREATE OR REPLACE FUNCTION public.promotion_activity_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_page INTEGER := GREATEST(COALESCE(NULLIF(v_query->>'page', '')::integer, 1), 1);
    v_page_size INTEGER := LEAST(GREATEST(COALESCE(NULLIF(v_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT a.*,
               (SELECT COUNT(*)::integer FROM cbos.promotion_hit_log AS h
                 WHERE h.tenant_id = a.tenant_id AND h.activity_id = a.id) AS hit_count,
               (SELECT COALESCE(SUM(h.discount_cents), 0)::bigint FROM cbos.promotion_hit_log AS h
                 WHERE h.tenant_id = a.tenant_id AND h.activity_id = a.id) AS discount_total_cents
        FROM cbos.promotion_activity AS a
        WHERE a.tenant_id = p_tenant_id
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', a.id, 'type', a.type, 'name', a.name, 'rules', a.rules_json,
                'startAt', to_char(a.start_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'endAt', to_char(a.end_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'status', a.status, 'priority', a.priority,
                'hitCount', a.hit_count, 'discountTotalCents', a.discount_total_cents
            ) ORDER BY a.priority DESC, a.id DESC)
            FROM (SELECT * FROM filtered ORDER BY priority DESC, id DESC LIMIT v_page_size OFFSET v_offset) AS a
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

-- 固定顺序叠加重算：服务端权威，忽略客户端传入的优惠金额
CREATE OR REPLACE FUNCTION public.promotion_calc(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_goods BIGINT := COALESCE(NULLIF(p_payload->>'goodsAmountCents', '')::bigint, -1);
    v_quantity INTEGER := GREATEST(COALESCE(NULLIF(p_payload->>'quantity', '')::integer, 1), 1);
    v_freight BIGINT := COALESCE(NULLIF(p_payload->>'freightFeeCents', '')::bigint, 0);
    v_coupon BIGINT := GREATEST(COALESCE(NULLIF(p_payload->>'couponDiscountCents', '')::bigint, 0), 0);
    v_point BIGINT := GREATEST(COALESCE(NULLIF(p_payload->>'pointRedeemCents', '')::bigint, 0), 0);
    v_employee_milli BIGINT := COALESCE(NULLIF(p_payload->>'employeeDiscountRateMilli', '')::bigint, 0);
    v_round BIGINT := COALESCE(NULLIF(p_payload->>'roundCents', '')::bigint, 0);
    v_act RECORD;
    v_min BIGINT;
    v_min_qty BIGINT;
    v_reduction BIGINT;
    v_rate_milli BIGINT;
    v_full_reduction BIGINT := 0;
    v_full_reduction_id BIGINT := NULL;
    v_full_reduction_name TEXT := NULL;
    v_full_discount BIGINT := 0;
    v_full_discount_id BIGINT := NULL;
    v_full_discount_name TEXT := NULL;
    v_freight_waived BOOLEAN := FALSE;
    v_freight_hits JSONB := '[]'::jsonb;
    v_hits JSONB := '[]'::jsonb;
    v_after_activity BIGINT;
    v_coupon_applied BIGINT;
    v_point_cap BIGINT;
    v_point_applied BIGINT;
    v_employee BIGINT;
    v_round_applied BIGINT;
    v_goods_payable BIGINT;
    v_freight_applied BIGINT;
    v_payable BIGINT;
BEGIN
    IF v_goods < 0 OR v_freight < 0 OR v_freight > 1000000000 OR v_goods > 1000000000
       OR v_employee_milli < 0 OR v_employee_milli > 1000 OR v_round < 0 OR v_round > 99 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '结算金额或折扣参数不合法');
    END IF;
    FOR v_act IN
        SELECT a.* FROM cbos.promotion_activity AS a
        WHERE a.tenant_id = p_tenant_id AND a.status = 2
          AND a.start_at <= NOW() AND a.end_at > NOW()
        ORDER BY a.priority DESC, a.id ASC
    LOOP
        v_min := COALESCE(NULLIF(v_act.rules_json->>'minAmountCents', '')::bigint, 0);
        v_min_qty := COALESCE(NULLIF(v_act.rules_json->>'minQuantity', '')::bigint, 1);
        IF v_goods < v_min OR v_quantity < v_min_qty THEN
            CONTINUE;
        END IF;
        IF v_act.type = 'FULL_REDUCTION' THEN
            v_reduction := LEAST(COALESCE(NULLIF(v_act.rules_json->>'discountCents', '')::bigint, 0), v_goods);
            IF v_reduction > v_full_reduction THEN
                v_full_reduction := v_reduction;
                v_full_reduction_id := v_act.id;
                v_full_reduction_name := v_act.name;
            END IF;
        ELSIF v_act.type = 'FULL_DISCOUNT' THEN
            v_rate_milli := COALESCE(NULLIF(v_act.rules_json->>'discountRateMilli', '')::bigint, 1000);
            v_reduction := floor(v_goods::numeric * (1000 - v_rate_milli) / 1000.0)::bigint;
            IF v_reduction > v_full_discount THEN
                v_full_discount := v_reduction;
                v_full_discount_id := v_act.id;
                v_full_discount_name := v_act.name;
            END IF;
        ELSIF v_act.type = 'FREE_SHIPPING' THEN
            v_freight_waived := TRUE;
            v_freight_hits := v_freight_hits || jsonb_build_array(jsonb_build_object(
                'activityId', v_act.id, 'name', v_act.name, 'type', v_act.type, 'discountCents', 0
            ));
        END IF;
    END LOOP;
    IF v_full_reduction_id IS NOT NULL THEN
        v_hits := v_hits || jsonb_build_array(jsonb_build_object(
            'activityId', v_full_reduction_id, 'name', v_full_reduction_name,
            'type', 'FULL_REDUCTION', 'discountCents', v_full_reduction
        ));
    END IF;
    IF v_full_discount_id IS NOT NULL THEN
        v_hits := v_hits || jsonb_build_array(jsonb_build_object(
            'activityId', v_full_discount_id, 'name', v_full_discount_name,
            'type', 'FULL_DISCOUNT', 'discountCents', v_full_discount
        ));
    END IF;
    v_hits := v_hits || v_freight_hits;

    v_after_activity := GREATEST(v_goods - v_full_reduction - v_full_discount, 0);
    v_coupon_applied := LEAST(v_coupon, v_after_activity);
    v_point_cap := floor(GREATEST(v_after_activity - v_coupon_applied, 0) * 0.5)::bigint;
    v_point_applied := LEAST(v_point, v_point_cap, GREATEST(v_after_activity - v_coupon_applied, 0));
    v_employee := floor((GREATEST(v_after_activity - v_coupon_applied - v_point_applied, 0))::numeric * v_employee_milli / 1000.0)::bigint;
    v_round_applied := LEAST(v_round, GREATEST(v_after_activity - v_coupon_applied - v_point_applied - v_employee, 0) % 100);
    v_goods_payable := GREATEST(v_after_activity - v_coupon_applied - v_point_applied - v_employee - v_round_applied, 0);
    v_freight_applied := CASE WHEN v_freight_waived THEN 0 ELSE v_freight END;
    v_payable := v_goods_payable + v_freight_applied;

    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'goodsAmountCents', v_goods,
        'activityDiscountCents', v_full_reduction + v_full_discount,
        'couponDiscountCents', v_coupon_applied,
        'pointDiscountCents', v_point_applied,
        'employeeDiscountCents', v_employee,
        'roundCents', v_round_applied,
        'freightFeeCents', v_freight_applied,
        'freightWaived', v_freight_waived,
        'payableAmountCents', v_payable,
        'hitActivities', v_hits
    ));
END;
$$;

-- 结算落库：计算优惠并幂等写入命中日志
CREATE OR REPLACE FUNCTION public.promotion_apply(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order_id BIGINT := NULLIF(p_payload->>'orderId', '')::bigint;
    v_calc jsonb := public.promotion_calc(p_tenant_id, p_payload);
    v_hit JSONB;
    v_inserted INTEGER := 0;
BEGIN
    IF COALESCE(v_calc->>'ok', 'false') <> 'true' THEN
        RETURN v_calc;
    END IF;
    IF v_order_id IS NULL OR v_order_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单号不合法');
    END IF;
    FOR v_hit IN SELECT value FROM jsonb_array_elements(v_calc->'data'->'hitActivities') LOOP
        INSERT INTO cbos.promotion_hit_log (tenant_id, activity_id, order_id, discount_cents)
        VALUES (p_tenant_id, (v_hit->>'activityId')::bigint, v_order_id, (v_hit->>'discountCents')::bigint)
        ON CONFLICT (tenant_id, order_id, activity_id) DO NOTHING;
        GET DIAGNOSTICS v_inserted = ROW_COUNT;
        IF v_inserted > 0 THEN
            UPDATE cbos.promotion_activity AS a
               SET updated_at = NOW()
             WHERE a.id = (v_hit->>'activityId')::bigint AND a.tenant_id = p_tenant_id;
        END IF;
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'data', v_calc->'data' || jsonb_build_object('isIdempotent', false));
END;
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'promotion_activity_upsert(bigint, jsonb)',
        'promotion_activity_list(bigint, jsonb)',
        'promotion_calc(bigint, jsonb)',
        'promotion_apply(bigint, jsonb)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
