-- ============================================================================
-- 0047_coupon_rpc：优惠券生命周期 RPC（模板 / 发放 / 领取 / 核销 / 回退 / 过期 / 统计）
-- 约定：抵扣金额由服务端按模板类型重算；领取按 (tenant_id, customer_id, template_id, receive_batch) 幂等；
--       核销按 (tenant_id, order_id, template_id) 幂等；退款回退按 (tenant_id, order_id, coupon_id) 幂等。
-- 安全：全部 SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public._coupon_code(p_tenant_id bigint)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT 'C' || upper(substr(md5(random()::text || clock_timestamp()::text || p_tenant_id::text), 1, 16))
$$;

CREATE OR REPLACE FUNCTION public.coupon_template_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_type TEXT := NULLIF(btrim(COALESCE(p_payload->>'type', '')), '');
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_value BIGINT := COALESCE(NULLIF(p_payload->>'valueCents', '')::bigint, 0);
    v_rate NUMERIC(5, 4) := COALESCE(NULLIF(p_payload->>'discountRate', '')::numeric, 1);
    v_min BIGINT := COALESCE(NULLIF(p_payload->>'minAmountCents', '')::bigint, 0);
    v_total INTEGER := NULLIF(p_payload->>'totalCount', '')::integer;
    v_per_user INTEGER := COALESCE(NULLIF(p_payload->>'perUserLimit', '')::integer, 1);
    v_start TIMESTAMPTZ := NULLIF(p_payload->>'startAt', '')::timestamptz;
    v_end TIMESTAMPTZ := NULLIF(p_payload->>'endAt', '')::timestamptz;
    v_scene TEXT := NULLIF(btrim(COALESCE(p_payload->>'sceneCode', '')), '');
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
    v_remain INTEGER;
BEGIN
    IF v_type IS NULL OR v_type NOT IN ('FULL_REDUCTION', 'DISCOUNT', 'NEWCOMER', 'FREIGHT') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '券类型不合法');
    END IF;
    IF v_name = '' OR char_length(v_name) > 64 OR v_total IS NULL OR v_total <= 0 OR v_total > 1000000
       OR v_per_user <= 0 OR v_per_user > 100
       OR v_value < 0 OR v_value > 1000000000 OR v_min < 0 OR v_min > 1000000000
       OR v_rate <= 0 OR v_rate > 1 OR v_status NOT IN (0, 1, 2, 3)
       OR v_start IS NULL OR v_end IS NULL OR v_start >= v_end
       OR (v_scene IS NOT NULL AND v_scene !~ '^[A-Za-z0-9_-]{4,32}$') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '券模板参数不合法');
    END IF;
    IF v_id IS NOT NULL THEN
        SELECT remain_count INTO v_remain FROM cbos.coupon_template
        WHERE id = v_id AND tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '券模板不存在');
        END IF;
        IF v_total < v_remain THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '总量不能小于剩余库存');
        END IF;
        UPDATE cbos.coupon_template AS t
           SET type = v_type, name = v_name, value_cents = v_value, discount_rate = v_rate,
               min_amount_cents = v_min, total_count = v_total, per_user_limit = v_per_user,
               start_at = v_start, end_at = v_end, scene_code = v_scene, status = v_status, updated_at = NOW()
         WHERE t.id = v_id AND t.tenant_id = p_tenant_id;
    ELSE
        INSERT INTO cbos.coupon_template
            (tenant_id, type, name, value_cents, discount_rate, min_amount_cents,
             total_count, remain_count, per_user_limit, start_at, end_at, scene_code, status)
        VALUES (p_tenant_id, v_type, v_name, v_value, v_rate, v_min,
                v_total, v_total, v_per_user, v_start, v_end, v_scene, v_status)
        RETURNING id INTO v_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'name', v_name, 'status', v_status));
EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '同名券模板已存在');
END;
$$;

CREATE OR REPLACE FUNCTION public.coupon_template_list(p_tenant_id bigint, p_query jsonb)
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
        SELECT t.*,
               (SELECT COUNT(*)::integer FROM cbos.user_coupon AS u
                 WHERE u.tenant_id = t.tenant_id AND u.template_id = t.id) AS received_count,
               (SELECT COUNT(*)::integer FROM cbos.user_coupon AS u
                 WHERE u.tenant_id = t.tenant_id AND u.template_id = t.id AND u.status = 'USED') AS used_count
        FROM cbos.coupon_template AS t
        WHERE t.tenant_id = p_tenant_id
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', t.id,
                'type', t.type,
                'name', t.name,
                'valueCents', t.value_cents,
                'discountRate', t.discount_rate::text,
                'minAmountCents', t.min_amount_cents,
                'totalCount', t.total_count,
                'remainCount', t.remain_count,
                'perUserLimit', t.per_user_limit,
                'startAt', to_char(t.start_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'endAt', to_char(t.end_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'sceneCode', t.scene_code,
                'status', t.status,
                'receivedCount', t.received_count,
                'usedCount', t.used_count,
                'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY t.id DESC)
            FROM (SELECT * FROM filtered ORDER BY id DESC LIMIT v_page_size OFFSET v_offset) AS t
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

-- 发放与主动领券共用的原子入账逻辑
CREATE OR REPLACE FUNCTION public._coupon_grant(
    p_tenant_id bigint,
    p_template_id bigint,
    p_customer_id bigint,
    p_receive_batch text,
    p_scene_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_template cbos.coupon_template%ROWTYPE;
    v_existing cbos.user_coupon%ROWTYPE;
    v_received INTEGER;
    v_code TEXT;
    v_id BIGINT;
BEGIN
    SELECT * INTO v_template FROM cbos.coupon_template AS t
    WHERE t.id = p_template_id AND t.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '券模板不存在');
    END IF;
    IF v_template.status <> 1 OR NOW() < v_template.start_at OR NOW() > v_template.end_at THEN
        RETURN jsonb_build_object('ok', false, 'code', 'COUPON_NOT_ACTIVE', 'message', '券模板未生效或已过期');
    END IF;
    IF v_template.scene_code IS NOT NULL AND v_template.scene_code <> COALESCE(NULLIF(btrim(p_scene_code), ''), '') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SCENE_MISMATCH', 'message', '场景券与当前场景不匹配');
    END IF;
    PERFORM 1 FROM cbos.customer AS c WHERE c.id = p_customer_id AND c.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND', 'message', '顾客不存在');
    END IF;
    SELECT * INTO v_existing FROM cbos.user_coupon AS u
    WHERE u.tenant_id = p_tenant_id AND u.customer_id = p_customer_id
      AND u.template_id = p_template_id AND u.receive_batch = p_receive_batch LIMIT 1;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_existing.id, 'code', v_existing.code, 'status', v_existing.status, 'isIdempotent', true
        ));
    END IF;
    SELECT COUNT(*)::integer INTO v_received FROM cbos.user_coupon AS u
    WHERE u.tenant_id = p_tenant_id AND u.customer_id = p_customer_id AND u.template_id = p_template_id;
    IF v_received >= v_template.per_user_limit OR v_template.remain_count <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'LIMIT_EXCEEDED', 'message', '领取数量已达上限或库存不足');
    END IF;
    UPDATE cbos.coupon_template AS t
       SET remain_count = t.remain_count - 1, updated_at = NOW()
     WHERE t.id = v_template.id AND t.tenant_id = p_tenant_id AND t.remain_count > 0;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'LIMIT_EXCEEDED', 'message', '券库存不足');
    END IF;
    v_code := public._coupon_code(p_tenant_id);
    INSERT INTO cbos.user_coupon
        (tenant_id, customer_id, template_id, code, receive_batch, status, expire_at)
    VALUES (p_tenant_id, p_customer_id, p_template_id, v_code, p_receive_batch, 'UNUSED', v_template.end_at)
    RETURNING id INTO v_id;
    INSERT INTO cbos.coupon_log (tenant_id, coupon_id, customer_id, action, detail_json)
    VALUES (p_tenant_id, v_id, p_customer_id, 'RECEIVE', jsonb_build_object('templateId', p_template_id));
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'code', v_code, 'status', 'UNUSED', 'isIdempotent', false
    ));
EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '券码冲突，请重试');
END;
$$;

CREATE OR REPLACE FUNCTION public.coupon_issue(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_template_id BIGINT := NULLIF(p_payload->>'templateId', '')::bigint;
    v_customer_id BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_batch TEXT := 'issue:' || NULLIF(btrim(COALESCE(p_payload->>'receiveBatch', '')), '');
BEGIN
    IF v_template_id IS NULL OR v_customer_id IS NULL OR btrim(COALESCE(p_payload->>'receiveBatch', '')) = ''
       OR char_length(v_batch) > 64 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '发放参数不完整');
    END IF;
    RETURN public._coupon_grant(p_tenant_id, v_template_id, v_customer_id, v_batch, NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.coupon_receive(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_template_id BIGINT := NULLIF(p_payload->>'templateId', '')::bigint;
    v_customer_id BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_scene TEXT := NULLIF(btrim(COALESCE(p_payload->>'sceneCode', '')), '');
    v_received INTEGER;
BEGIN
    IF v_template_id IS NULL OR v_customer_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '领券参数不完整');
    END IF;
    SELECT COUNT(*)::integer INTO v_received FROM cbos.user_coupon AS u
    WHERE u.tenant_id = p_tenant_id AND u.customer_id = v_customer_id AND u.template_id = v_template_id;
    RETURN public._coupon_grant(p_tenant_id, v_template_id, v_customer_id, 'receive:' || (v_received + 1), v_scene);
END;
$$;

-- 核销：服务端按模板重算抵扣金额，场景、归属、门槛与有效期校验齐全
CREATE OR REPLACE FUNCTION public.coupon_use(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_coupon_id BIGINT := NULLIF(p_payload->>'userCouponId', '')::bigint;
    v_customer_id BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_order_id BIGINT := NULLIF(p_payload->>'orderId', '')::bigint;
    v_goods BIGINT := NULLIF(p_payload->>'goodsAmountCents', '')::bigint;
    v_scene TEXT := NULLIF(btrim(COALESCE(p_payload->>'sceneCode', '')), '');
    v_coupon cbos.user_coupon%ROWTYPE;
    v_template cbos.coupon_template%ROWTYPE;
    v_existing cbos.user_coupon%ROWTYPE;
    v_discount BIGINT := 0;
    v_log jsonb;
BEGIN
    IF v_coupon_id IS NULL OR v_customer_id IS NULL OR v_order_id IS NULL OR v_goods IS NULL OR v_goods < 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '核销参数不合法');
    END IF;
    SELECT * INTO v_existing FROM cbos.user_coupon AS u
    WHERE u.tenant_id = p_tenant_id AND u.order_id = v_order_id LIMIT 1;
    IF FOUND AND v_existing.id = v_coupon_id THEN
        SELECT l.detail_json INTO v_log FROM cbos.coupon_log AS l
        WHERE l.tenant_id = p_tenant_id AND l.coupon_id = v_coupon_id AND l.action = 'USE'
          AND l.detail_json->>'orderId' = v_order_id::text
        ORDER BY l.id DESC LIMIT 1;
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'couponId', v_coupon_id, 'orderId', v_order_id,
            'discountCents', COALESCE((v_log->>'discountCents')::bigint, 0),
            'isIdempotent', true
        ));
    END IF;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '同一订单只能使用一张券');
    END IF;
    SELECT * INTO v_coupon FROM cbos.user_coupon AS u
    WHERE u.id = v_coupon_id AND u.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '用户券不存在');
    END IF;
    IF v_coupon.customer_id <> v_customer_id THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '券不属于当前顾客');
    END IF;
    IF v_coupon.status <> 'UNUSED' OR v_coupon.expire_at <= NOW() THEN
        RETURN jsonb_build_object('ok', false, 'code', 'COUPON_UNAVAILABLE', 'message', '券已使用或已过期');
    END IF;
    SELECT * INTO v_template FROM cbos.coupon_template AS t
    WHERE t.id = v_coupon.template_id AND t.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '券模板不存在');
    END IF;
    IF v_template.scene_code IS NOT NULL AND v_template.scene_code <> v_scene THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SCENE_MISMATCH', 'message', '场景券与当前场景不匹配');
    END IF;
    IF v_goods < v_template.min_amount_cents THEN
        RETURN jsonb_build_object('ok', false, 'code', 'THRESHOLD_NOT_MET', 'message', '未达到券使用门槛');
    END IF;
    IF v_template.type IN ('FULL_REDUCTION', 'NEWCOMER') THEN
        v_discount := LEAST(v_template.value_cents, v_goods);
    ELSIF v_template.type = 'DISCOUNT' THEN
        v_discount := round(v_goods::numeric * (1 - v_template.discount_rate))::bigint;
    END IF;
    UPDATE cbos.user_coupon AS u
       SET status = 'USED', order_id = v_order_id, used_at = NOW()
     WHERE u.id = v_coupon_id AND u.tenant_id = p_tenant_id AND u.status = 'UNUSED';
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '券状态已变更');
    END IF;
    INSERT INTO cbos.coupon_log (tenant_id, coupon_id, customer_id, action, detail_json)
    VALUES (p_tenant_id, v_coupon_id, v_customer_id, 'USE',
            jsonb_build_object('orderId', v_order_id, 'templateId', v_template.id, 'discountCents', v_discount));
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'couponId', v_coupon_id, 'templateId', v_template.id, 'type', v_template.type,
        'orderId', v_order_id, 'discountCents', v_discount,
        'freightWaived', v_template.type = 'FREIGHT', 'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.coupon_refund(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_coupon_id BIGINT := NULLIF(p_payload->>'userCouponId', '')::bigint;
    v_order_id BIGINT := NULLIF(p_payload->>'orderId', '')::bigint;
    v_coupon cbos.user_coupon%ROWTYPE;
BEGIN
    IF v_coupon_id IS NULL OR v_order_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '回退参数不完整');
    END IF;
    SELECT * INTO v_coupon FROM cbos.user_coupon AS u
    WHERE u.id = v_coupon_id AND u.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '用户券不存在');
    END IF;
    IF v_coupon.order_id IS DISTINCT FROM v_order_id THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '券与订单不匹配');
    END IF;
    IF v_coupon.status = 'REFUNDED' THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'couponId', v_coupon_id, 'status', 'REFUNDED', 'isIdempotent', true
        ));
    END IF;
    IF v_coupon.status <> 'USED' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '当前券状态不可回退');
    END IF;
    UPDATE cbos.user_coupon AS u SET status = 'REFUNDED'
    WHERE u.id = v_coupon_id AND u.tenant_id = p_tenant_id;
    INSERT INTO cbos.coupon_log (tenant_id, coupon_id, customer_id, action, detail_json)
    VALUES (p_tenant_id, v_coupon_id, v_coupon.customer_id, 'REFUND', jsonb_build_object('orderId', v_order_id));
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'couponId', v_coupon_id, 'status', 'REFUNDED', 'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.coupon_expire(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 1000);
    v_expired BIGINT[];
BEGIN
    WITH targets AS (
        SELECT u.id, u.customer_id FROM cbos.user_coupon AS u
        WHERE u.tenant_id = p_tenant_id AND u.status = 'UNUSED' AND u.expire_at <= NOW()
        ORDER BY u.id LIMIT v_limit FOR UPDATE
    ), expired AS (
        UPDATE cbos.user_coupon AS u
           SET status = 'EXPIRED'
         FROM targets AS t WHERE u.id = t.id
        RETURNING u.id, u.customer_id
    ), logged AS (
        INSERT INTO cbos.coupon_log (tenant_id, coupon_id, customer_id, action, detail_json)
        SELECT p_tenant_id, id, customer_id, 'EXPIRE', '{}'::jsonb FROM expired
        RETURNING coupon_id
    )
    SELECT COALESCE(array_agg(coupon_id), ARRAY[]::bigint[]) INTO v_expired FROM logged;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'expiredCount', COALESCE(array_length(v_expired, 1), 0), 'couponIds', to_jsonb(v_expired)
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.coupon_stats(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH by_template AS (
        SELECT t.id AS template_id, t.name,
               COUNT(u.id)::integer AS received,
               COUNT(u.id) FILTER (WHERE u.status = 'USED')::integer AS used,
               COUNT(u.id) FILTER (WHERE u.status = 'REFUNDED')::integer AS refunded,
               COUNT(u.id) FILTER (WHERE u.status = 'EXPIRED')::integer AS expired
        FROM cbos.coupon_template AS t
        LEFT JOIN cbos.user_coupon AS u
               ON u.tenant_id = t.tenant_id AND u.template_id = t.id
        WHERE t.tenant_id = p_tenant_id
        GROUP BY t.id, t.name
    )
    SELECT jsonb_build_object(
        'totalReceived', COALESCE(SUM(received), 0),
        'totalUsed', COALESCE(SUM(used), 0),
        'totalRefunded', COALESCE(SUM(refunded), 0),
        'totalExpired', COALESCE(SUM(expired), 0),
        'templates', COALESCE(jsonb_agg(jsonb_build_object(
            'templateId', template_id, 'name', name, 'received', received,
            'used', used, 'refunded', refunded, 'expired', expired
        ) ORDER BY template_id), '[]'::jsonb)
    )
    FROM by_template
$$;

CREATE OR REPLACE FUNCTION public.coupon_my_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_customer_id BIGINT := NULLIF(v_query->>'customerId', '')::bigint;
    v_status TEXT := NULLIF(btrim(COALESCE(v_query->>'status', '')), '');
    v_page INTEGER := GREATEST(COALESCE(NULLIF(v_query->>'page', '')::integer, 1), 1);
    v_page_size INTEGER := LEAST(GREATEST(COALESCE(NULLIF(v_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_result jsonb;
BEGIN
    IF v_customer_id IS NULL OR v_customer_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '顾客标识不合法');
    END IF;
    IF v_status IS NOT NULL AND v_status NOT IN ('UNUSED', 'USED', 'REFUNDED', 'EXPIRED') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '券状态不合法');
    END IF;
    WITH filtered AS (
        SELECT u.*, t.name, t.type, t.value_cents, t.discount_rate, t.min_amount_cents, t.scene_code
        FROM cbos.user_coupon AS u
        JOIN cbos.coupon_template AS t ON t.id = u.template_id AND t.tenant_id = u.tenant_id
        WHERE u.tenant_id = p_tenant_id AND u.customer_id = v_customer_id
          AND (v_status IS NULL OR u.status = v_status)
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', u.id, 'templateId', u.template_id, 'name', u.name, 'type', u.type,
                'code', u.code, 'status', u.status, 'orderId', u.order_id,
                'valueCents', u.value_cents, 'discountRate', u.discount_rate::text,
                'minAmountCents', u.min_amount_cents, 'sceneCode', u.scene_code,
                'receivedAt', to_char(u.received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'expireAt', to_char(u.expire_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY u.id DESC)
            FROM (SELECT * FROM filtered ORDER BY id DESC LIMIT v_page_size OFFSET v_offset) AS u
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        '_coupon_code(bigint)',
        'coupon_template_upsert(bigint, jsonb)',
        'coupon_template_list(bigint, jsonb)',
        '_coupon_grant(bigint, bigint, bigint, text, text)',
        'coupon_issue(bigint, jsonb)',
        'coupon_receive(bigint, jsonb)',
        'coupon_use(bigint, jsonb)',
        'coupon_refund(bigint, jsonb)',
        'coupon_expire(bigint, integer)',
        'coupon_stats(bigint)',
        'coupon_my_list(bigint, jsonb)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
