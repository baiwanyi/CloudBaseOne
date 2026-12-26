-- ============================================================================
-- 0068_dashboard_rpc：经营日聚合、预估快照、偏差原因与分析告警 RPC
-- 约定：日聚合从 orders 服务端重算并幂等落库；预估基于近 7 日移动均值按预测天数线性外推；
--       预估偏差与分析告警均可追溯，告警处理记录操作人。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.daily_stats_snapshot(p_tenant_id bigint, p_date text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_date DATE := COALESCE(NULLIF(btrim(p_date), ''), to_char((NOW() AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD'))::date;
    v_rows INTEGER := 0;
BEGIN
    WITH agg AS (
        SELECT o.channel, o.store_id,
               COUNT(*)::integer AS order_count,
               SUM(o.paid_amount_cents)::bigint AS paid_amount_cents,
               COALESCE(SUM(r.amount_cents), 0)::bigint AS refund_cents
        FROM cbos.orders AS o
        LEFT JOIN cbos.refund AS r
               ON r.tenant_id = o.tenant_id AND r.order_id = o.id AND r.status = 'SUCCESS'
        WHERE o.tenant_id = p_tenant_id
          AND (o.paid_at AT TIME ZONE 'UTC')::date = v_date
        GROUP BY o.channel, o.store_id
    )
    INSERT INTO cbos.daily_stats (tenant_id, stat_date, channel, store_id, order_count, paid_amount_cents, refund_cents)
    SELECT p_tenant_id, v_date, channel, store_id, order_count, paid_amount_cents, refund_cents FROM agg
    ON CONFLICT (tenant_id, stat_date, channel, store_id) DO UPDATE
        SET order_count = EXCLUDED.order_count,
            paid_amount_cents = EXCLUDED.paid_amount_cents,
            refund_cents = EXCLUDED.refund_cents,
            updated_at = NOW();
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'statDate', to_char(v_date, 'YYYY-MM-DD'), 'rows', v_rows
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.daily_stats_list(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'statDate', to_char(d.stat_date, 'YYYY-MM-DD'),
            'orderCount', d.order_count, 'paidAmountCents', d.paid_amount_cents, 'refundCents', d.refund_cents
        ) ORDER BY d.stat_date DESC)
        FROM (
            SELECT stat_date, SUM(order_count)::integer AS order_count,
                   SUM(paid_amount_cents)::bigint AS paid_amount_cents,
                   SUM(refund_cents)::bigint AS refund_cents
            FROM cbos.daily_stats
            WHERE tenant_id = p_tenant_id
            GROUP BY stat_date
            ORDER BY stat_date DESC LIMIT LEAST(GREATEST(COALESCE(p_limit, 30), 1), 100)
        ) AS d
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.forecast_snapshot_generate(p_tenant_id bigint, p_forecast_date text, p_horizon_days integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_date DATE := COALESCE(NULLIF(btrim(p_forecast_date), '')::date, (NOW() AT TIME ZONE 'UTC')::date);
    v_horizon INTEGER := LEAST(GREATEST(COALESCE(p_horizon_days, 7), 1), 30);
    v_avg NUMERIC := 0;
    v_predicted BIGINT;
    v_id BIGINT;
BEGIN
    SELECT COALESCE(AVG(day_total), 0) INTO v_avg
    FROM (
        SELECT SUM(paid_amount_cents) AS day_total
        FROM cbos.daily_stats
        WHERE tenant_id = p_tenant_id AND stat_date >= v_date - 7 AND stat_date < v_date
        GROUP BY stat_date
    ) AS days;
    v_predicted := round(v_avg * v_horizon)::bigint;
    INSERT INTO cbos.forecast_snapshot (tenant_id, forecast_date, horizon_days, predicted_amount_cents, model_version)
    VALUES (p_tenant_id, v_date, v_horizon, v_predicted, 'moving_avg_7d')
    ON CONFLICT (tenant_id, forecast_date, horizon_days) DO UPDATE
        SET predicted_amount_cents = EXCLUDED.predicted_amount_cents, updated_at = NOW()
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'forecastDate', to_char(v_date, 'YYYY-MM-DD'),
        'horizonDays', v_horizon, 'predictedAmountCents', v_predicted
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.forecast_snapshot_list(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', f.id, 'forecastDate', to_char(f.forecast_date, 'YYYY-MM-DD'),
            'horizonDays', f.horizon_days, 'predictedAmountCents', f.predicted_amount_cents,
            'actualAmountCents', f.actual_amount_cents, 'modelVersion', f.model_version
        ) ORDER BY f.forecast_date DESC, f.id DESC)
        FROM (
            SELECT * FROM cbos.forecast_snapshot WHERE tenant_id = p_tenant_id
            ORDER BY forecast_date DESC, id DESC LIMIT LEAST(GREATEST(COALESCE(p_limit, 30), 1), 100)
        ) AS f
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.forecast_deviation_add(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_forecast_id BIGINT := NULLIF(p_payload->>'forecastId', '')::bigint;
    v_reason TEXT := btrim(COALESCE(p_payload->>'reason', ''));
    v_created_by TEXT := LEFT(btrim(COALESCE(p_payload->>'createdBy', '')), 128);
    v_id BIGINT;
BEGIN
    IF v_forecast_id IS NULL OR v_reason = '' OR char_length(v_reason) > 512 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '偏差原因参数不合法');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.forecast_snapshot WHERE id = v_forecast_id AND tenant_id = p_tenant_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '预估快照不存在');
    END IF;
    INSERT INTO cbos.forecast_deviation_reason (tenant_id, forecast_id, reason, created_by)
    VALUES (p_tenant_id, v_forecast_id, v_reason, v_created_by)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'forecastId', v_forecast_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.analysis_alert_raise(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_type TEXT := NULLIF(btrim(COALESCE(p_payload->>'alertType', '')), '');
    v_severity TEXT := NULLIF(btrim(COALESCE(p_payload->>'severity', '')), '');
    v_message TEXT := btrim(COALESCE(p_payload->>'message', ''));
    v_id BIGINT;
BEGIN
    IF v_type NOT IN ('SALES_DROP', 'FORECAST_DEVIATION', 'STOCK_HEALTH', 'REFUND_SPIKE')
       OR v_severity NOT IN ('INFO', 'WARN', 'CRITICAL')
       OR v_message = '' OR char_length(v_message) > 512 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '分析告警参数不合法');
    END IF;
    INSERT INTO cbos.analysis_alert (tenant_id, alert_type, severity, message)
    VALUES (p_tenant_id, v_type, v_severity, v_message)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'severity', v_severity));
END;
$$;

CREATE OR REPLACE FUNCTION public.analysis_alert_handle(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_handled_by TEXT := LEFT(btrim(COALESCE(p_payload->>'handledBy', '')), 128);
BEGIN
    IF v_id IS NULL OR v_handled_by = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '处理参数不完整');
    END IF;
    UPDATE cbos.analysis_alert AS a
       SET status = 1, handled_by = v_handled_by, handled_at = NOW()
     WHERE a.id = v_id AND a.tenant_id = p_tenant_id AND a.status = 0;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '告警不存在或已处理');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'status', 1));
END;
$$;

CREATE OR REPLACE FUNCTION public.analysis_alert_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_status SMALLINT := NULLIF(v_query->>'status', '')::smallint;
    v_limit INTEGER := LEAST(GREATEST(COALESCE(NULLIF(v_query->>'limit', '')::integer, 30), 1), 100);
BEGIN
    IF v_status IS NOT NULL AND v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '告警状态不合法');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', a.id, 'alertType', a.alert_type, 'severity', a.severity, 'message', a.message,
            'status', a.status, 'handledBy', a.handled_by,
            'createdAt', to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY a.created_at DESC, a.id DESC)
        FROM (
            SELECT * FROM cbos.analysis_alert
            WHERE tenant_id = p_tenant_id AND (v_status IS NULL OR status = v_status)
            ORDER BY created_at DESC, id DESC LIMIT v_limit
        ) AS a
    ), '[]'::jsonb));
END;
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'daily_stats_snapshot(bigint, text)',
        'daily_stats_list(bigint, integer)',
        'forecast_snapshot_generate(bigint, text, integer)',
        'forecast_snapshot_list(bigint, integer)',
        'forecast_deviation_add(bigint, jsonb)',
        'analysis_alert_raise(bigint, jsonb)',
        'analysis_alert_handle(bigint, jsonb)',
        'analysis_alert_list(bigint, jsonb)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
