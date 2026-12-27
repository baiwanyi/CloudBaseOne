-- ============================================================================
-- 0050_member_engagement：会员签到、积分过期与等级权益
-- 约定：签到按 (tenant_id, customer_id, checkin_date) 幂等，连续天数与奖励积分由服务端计算；
--       积分过期按 EARN 流水批次幂等冲减；等级由成长值流水与 member_level 配置推导，不另存等级快照。
-- 安全：签到表 FORCE RLS + tenant_isolation；函数 SECURITY DEFINER + 固定 search_path + 仅授 service_role。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.member_checkin_log (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    customer_id  BIGINT NOT NULL REFERENCES cbos.customer (id) ON DELETE CASCADE,
    checkin_date DATE NOT NULL,
    streak_days  INTEGER NOT NULL DEFAULT 1,
    reward_points BIGINT NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_member_checkin_date UNIQUE (tenant_id, customer_id, checkin_date),
    CONSTRAINT ck_member_checkin_streak CHECK (streak_days > 0),
    CONSTRAINT ck_member_checkin_reward CHECK (reward_points >= 0)
);
CREATE INDEX IF NOT EXISTS idx_member_checkin_customer ON cbos.member_checkin_log (tenant_id, customer_id, checkin_date DESC);

ALTER TABLE cbos.member_checkin_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.member_checkin_log FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos.member_checkin_log;
CREATE POLICY tenant_isolation ON cbos.member_checkin_log
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

-- 每日签到：连续 1/3/7 天阶梯奖励，默认 10 积分；同日重复签到幂等
CREATE OR REPLACE FUNCTION public.member_checkin(p_tenant_id bigint, p_customer_id bigint, p_checkin_date text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_date DATE := COALESCE(NULLIF(btrim(p_checkin_date), ''), to_char((NOW() AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD'))::date;
    v_existing cbos.member_checkin_log%ROWTYPE;
    v_prev_streak INTEGER := 0;
    v_streak INTEGER;
    v_reward BIGINT;
    v_point jsonb;
BEGIN
    IF p_customer_id IS NULL OR p_customer_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '顾客标识不合法');
    END IF;
    PERFORM 1 FROM cbos.customer AS c WHERE c.id = p_customer_id AND c.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND', 'message', '顾客不存在');
    END IF;
    SELECT * INTO v_existing FROM cbos.member_checkin_log AS l
    WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id AND l.checkin_date = v_date;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'checkinDate', to_char(v_existing.checkin_date, 'YYYY-MM-DD'),
            'streakDays', v_existing.streak_days,
            'rewardPoints', v_existing.reward_points,
            'isIdempotent', true
        ));
    END IF;
    SELECT l.streak_days INTO v_prev_streak FROM cbos.member_checkin_log AS l
    WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id
      AND l.checkin_date = v_date - 1 LIMIT 1;
    v_streak := COALESCE(v_prev_streak, 0) + 1;
    v_reward := CASE WHEN v_streak >= 7 THEN 50 WHEN v_streak >= 3 THEN 20 ELSE 10 END;
    INSERT INTO cbos.member_checkin_log
        (tenant_id, customer_id, checkin_date, streak_days, reward_points)
    VALUES (p_tenant_id, p_customer_id, v_date, v_streak, v_reward);
    v_point := public.member_point_apply(
        p_tenant_id, p_customer_id, NULL, 'EARN', v_reward, NULL,
        'checkin:' || to_char(v_date, 'YYYY-MM-DD'), 'system'
    );
    IF COALESCE(v_point->>'ok', 'false') <> 'true' THEN
        RAISE EXCEPTION '签到积分入账失败：%', COALESCE(v_point->>'code', 'UNKNOWN');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'checkinDate', to_char(v_date, 'YYYY-MM-DD'),
        'streakDays', v_streak,
        'rewardPoints', v_reward,
        'isIdempotent', false
    ));
END;
$$;

-- 积分过期：按 EARN 流水批次幂等冲减，单次处理上限由 p_limit 控制
CREATE OR REPLACE FUNCTION public.member_point_expire(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
    v_row RECORD;
    v_reverse jsonb;
    v_count INTEGER := 0;
    v_total BIGINT := 0;
BEGIN
    FOR v_row IN
        SELECT l.id, l.customer_id, l.change_amount, l.valid_until
        FROM cbos.member_point_log AS l
        WHERE l.tenant_id = p_tenant_id AND l.type = 'EARN'
          AND l.change_amount > 0 AND l.valid_until IS NOT NULL AND l.valid_until <= NOW()
          AND NOT EXISTS (
              SELECT 1 FROM cbos.member_point_log AS e
              WHERE e.tenant_id = l.tenant_id AND e.customer_id = l.customer_id
                AND e.order_id = l.id AND e.type = 'EXPIRE'
                AND e.refund_no = 'expire:' || l.id::text
          )
        ORDER BY l.id LIMIT v_limit FOR UPDATE OF l
    LOOP
        v_reverse := public.member_point_apply(
            p_tenant_id, v_row.customer_id, v_row.id, 'EXPIRE', -v_row.change_amount,
            NULL, 'expire:' || v_row.id::text, 'system'
        );
        IF COALESCE(v_reverse->>'ok', 'false') = 'true' THEN
            v_count := v_count + 1;
            v_total := v_total + v_row.change_amount;
        END IF;
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'expiredCount', v_count, 'expiredPoints', v_total
    ));
END;
$$;

-- 等级权益：按最新成长值匹配启用等级配置，附带签到连续天数
CREATE OR REPLACE FUNCTION public.member_level_get(p_tenant_id bigint, p_customer_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_growth BIGINT := 0;
    v_level RECORD;
    v_streak INTEGER := 0;
    v_last_checkin TEXT;
BEGIN
    SELECT COALESCE(l.after_amount, 0) INTO v_growth
    FROM cbos.member_growth_log AS l
    WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id
    ORDER BY l.id DESC LIMIT 1;
    SELECT l.code, l.name, l.discount_rate, l.point_rate INTO v_level
    FROM cbos.member_level AS l
    WHERE l.tenant_id = p_tenant_id AND l.status = 1 AND l.threshold <= v_growth
    ORDER BY l.threshold DESC, l.sort ASC, l.id ASC LIMIT 1;
    SELECT l.streak_days, to_char(l.checkin_date, 'YYYY-MM-DD') INTO v_streak, v_last_checkin
    FROM cbos.member_checkin_log AS l
    WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id
    ORDER BY l.checkin_date DESC LIMIT 1;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'growthAmount', v_growth,
        'levelCode', v_level.code,
        'levelName', v_level.name,
        'discountRate', v_level.discount_rate::text,
        'pointRate', v_level.point_rate::text,
        'checkinStreak', COALESCE(v_streak, 0),
        'lastCheckinDate', v_last_checkin
    ));
END;
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'member_checkin(bigint, bigint, text)',
        'member_point_expire(bigint, integer)',
        'member_level_get(bigint, bigint)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
