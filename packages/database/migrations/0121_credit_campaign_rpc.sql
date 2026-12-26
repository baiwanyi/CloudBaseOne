-- ============================================================================
-- 0070_credit_campaign_rpc：积分活动领取与流水/趋势/导出/平台账本只读 RPC
-- 约定：DAILY_LOGIN 领取按日幂等，发放走 credit_grant(source='CAMPAIGN') 并受每日总量限制；
--       明细与导出仅返回权威流水白名单，不暴露幂等键原文或敏感凭据。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.credit_campaign_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_code TEXT := NULLIF(btrim(COALESCE(p_payload->>'code', '')), '');
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_reward BIGINT := NULLIF(p_payload->>'rewardCredits', '')::bigint;
    v_limit INTEGER := COALESCE(NULLIF(p_payload->>'dailyLimit', '')::integer, 1000);
    v_start TIMESTAMPTZ := NULLIF(p_payload->>'startAt', '')::timestamptz;
    v_end TIMESTAMPTZ := NULLIF(p_payload->>'endAt', '')::timestamptz;
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
    v_id BIGINT;
BEGIN
    IF v_code IS NULL OR v_code !~ '^[A-Za-z0-9_-]{2,32}$' OR v_name = '' OR char_length(v_name) > 64
       OR v_reward IS NULL OR v_reward <= 0 OR v_reward > 1000000
       OR v_limit <= 0 OR v_limit > 1000000 OR v_start IS NULL OR v_end IS NULL
       OR v_start >= v_end OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '积分活动参数不合法');
    END IF;
    INSERT INTO cbos.credit_campaign (tenant_id, code, name, type, reward_credits, daily_limit, status, start_at, end_at)
    VALUES (p_tenant_id, v_code, v_name, 'DAILY_LOGIN', v_reward, v_limit, v_status, v_start, v_end)
    ON CONFLICT (tenant_id, code) DO UPDATE
        SET name = EXCLUDED.name, reward_credits = EXCLUDED.reward_credits,
            daily_limit = EXCLUDED.daily_limit, status = EXCLUDED.status,
            start_at = EXCLUDED.start_at, end_at = EXCLUDED.end_at, updated_at = NOW()
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'code', v_code, 'rewardCredits', v_reward));
END;
$$;

CREATE OR REPLACE FUNCTION public.credit_campaign_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', c.id, 'code', c.code, 'name', c.name, 'type', c.type,
            'rewardCredits', c.reward_credits, 'dailyLimit', c.daily_limit, 'status', c.status,
            'startAt', to_char(c.start_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'endAt', to_char(c.end_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY c.id DESC)
        FROM cbos.credit_campaign AS c WHERE c.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.credit_campaign_claim(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_code TEXT := NULLIF(btrim(COALESCE(p_payload->>'campaignCode', '')), '');
    v_customer_id BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_date DATE := (NOW() AT TIME ZONE 'UTC')::date;
    v_campaign cbos.credit_campaign%ROWTYPE;
    v_existing cbos.credit_campaign_claim%ROWTYPE;
    v_day_count INTEGER := 0;
    v_claim_id BIGINT;
    v_grant jsonb;
BEGIN
    IF v_code IS NULL OR v_customer_id IS NULL OR v_customer_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '领取参数不合法');
    END IF;
    SELECT * INTO v_campaign FROM cbos.credit_campaign AS c
    WHERE c.tenant_id = p_tenant_id AND c.code = v_code AND c.status = 1
      AND c.start_at <= NOW() AND c.end_at > NOW() FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CAMPAIGN_NOT_ACTIVE', 'message', '积分活动未生效或已结束');
    END IF;
    SELECT * INTO v_existing FROM cbos.credit_campaign_claim AS cl
    WHERE cl.tenant_id = p_tenant_id AND cl.campaign_id = v_campaign.id
      AND cl.customer_id = v_customer_id AND cl.claim_date = v_date;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'amount', v_existing.amount, 'claimDate', to_char(v_existing.claim_date, 'YYYY-MM-DD'),
            'isIdempotent', true
        ));
    END IF;
    SELECT COUNT(*)::integer INTO v_day_count FROM cbos.credit_campaign_claim AS cl
    WHERE cl.tenant_id = p_tenant_id AND cl.campaign_id = v_campaign.id AND cl.claim_date = v_date;
    IF v_day_count >= v_campaign.daily_limit THEN
        RETURN jsonb_build_object('ok', false, 'code', 'LIMIT_EXCEEDED', 'message', '今日领取名额已达上限');
    END IF;
    INSERT INTO cbos.credit_campaign_claim (tenant_id, campaign_id, customer_id, claim_date, amount)
    VALUES (p_tenant_id, v_campaign.id, v_customer_id, v_date, v_campaign.reward_credits)
    RETURNING id INTO v_claim_id;
    v_grant := public.credit_grant(p_tenant_id, jsonb_build_object(
        'source', 'CAMPAIGN',
        'amount', v_campaign.reward_credits::text,
        'idempotencyKey', 'campaign:' || v_campaign.id::text || ':' || v_customer_id::text || ':' || to_char(v_date, 'YYYYMMDD'),
        'refId', v_claim_id::text,
        'detail', jsonb_build_object('campaignCode', v_campaign.code)
    ));
    IF COALESCE(v_grant->>'ok', 'false') <> 'true' THEN
        RAISE EXCEPTION '积分入账失败：%', COALESCE(v_grant->>'message', 'UNKNOWN');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'amount', v_campaign.reward_credits, 'claimDate', to_char(v_date, 'YYYY-MM-DD'),
        'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.credit_ledger_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_event TEXT := NULLIF(btrim(COALESCE(v_query->>'eventType', '')), '');
    v_page INTEGER := GREATEST(COALESCE(NULLIF(v_query->>'page', '')::integer, 1), 1);
    v_page_size INTEGER := LEAST(GREATEST(COALESCE(NULLIF(v_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_result jsonb;
BEGIN
    IF v_event IS NOT NULL AND v_event NOT IN ('GRANT', 'RESERVE', 'COMMIT', 'RELEASE', 'ADJUST') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '流水类型不合法');
    END IF;
    WITH filtered AS (
        SELECT l.* FROM cbos.credit_ledger AS l
        WHERE l.tenant_id = p_tenant_id AND (v_event IS NULL OR l.event_type = v_event)
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', l.id, 'grantId', l.grant_id, 'delta', l.delta,
                'balanceAfter', l.balance_after, 'eventType', l.event_type, 'refId', l.ref_id,
                'createdAt', to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY l.id DESC)
            FROM (SELECT * FROM filtered ORDER BY id DESC LIMIT v_page_size OFFSET v_offset) AS l
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.credit_trend(p_tenant_id bigint, p_days integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'statDate', to_char(d.stat_date, 'YYYY-MM-DD'),
            'granted', d.granted, 'consumed', d.consumed, 'net', d.granted - d.consumed
        ) ORDER BY d.stat_date DESC)
        FROM (
            SELECT (created_at AT TIME ZONE 'UTC')::date AS stat_date,
                   COALESCE(SUM(delta) FILTER (WHERE event_type = 'GRANT'), 0)::bigint AS granted,
                   COALESCE(-SUM(delta) FILTER (WHERE event_type = 'COMMIT'), 0)::bigint AS consumed
            FROM cbos.credit_ledger
            WHERE tenant_id = p_tenant_id
              AND (created_at AT TIME ZONE 'UTC')::date >= (NOW() AT TIME ZONE 'UTC')::date - LEAST(GREATEST(COALESCE(p_days, 14), 1), 90)
            GROUP BY 1
        ) AS d
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.credit_export(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', l.id, 'delta', l.delta, 'balanceAfter', l.balance_after,
            'eventType', l.event_type, 'refId', l.ref_id,
            'createdAt', to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY l.id DESC)
        FROM (
            SELECT * FROM cbos.credit_ledger WHERE tenant_id = p_tenant_id
            ORDER BY id DESC LIMIT LEAST(GREATEST(COALESCE(p_limit, 1000), 1), 5000)
        ) AS l
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.credit_ledger_platform(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH by_source AS (
        SELECT source, COUNT(*)::integer AS grant_count, SUM(amount)::bigint AS total_granted
        FROM cbos.credit_grant WHERE tenant_id = p_tenant_id GROUP BY source
    )
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'source', s.source, 'grantCount', s.grant_count, 'totalGranted', s.total_granted
        ) ORDER BY s.source)
        FROM by_source AS s
    ), '[]'::jsonb))
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'credit_campaign_upsert(bigint, jsonb)',
        'credit_campaign_list(bigint)',
        'credit_campaign_claim(bigint, jsonb)',
        'credit_ledger_list(bigint, jsonb)',
        'credit_trend(bigint, integer)',
        'credit_export(bigint, integer)',
        'credit_ledger_platform(bigint)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
