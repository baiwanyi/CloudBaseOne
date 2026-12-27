-- ============================================================================
-- 0038_credit_rpc：租户积分计费 RPC（发放、三段式消费预留/提交/释放、余额、策略、目录与加量包查询）
-- 复用约定：云函数经 RdbService.rpc 调用；发放/预留按幂等键唯一，余额更新在事务内锁定账户行。
-- 安全：SECURITY DEFINER + 固定 search_path；所有租户数据按 p_tenant_id 过滤；金额与单价一律服务端计算，
--       不接收调用方传入的积分数量或单价；撤销 PUBLIC 仅授 service_role。
-- 幂等：grant 按 (tenant_id, idempotency_key) 唯一；reserve 命中已存在消费返回 isIdempotent=true；
--       commit/release 对相同目标状态幂等返回，不重复扣减或释放。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.credit_grant(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_source text := upper(btrim(COALESCE(v_payload->>'source', '')));
    v_amount_text text := btrim(COALESCE(v_payload->>'amount', ''));
    v_amount bigint;
    v_key text := btrim(COALESCE(v_payload->>'idempotencyKey', ''));
    v_expired_text text := NULLIF(btrim(COALESCE(v_payload->>'expiresAt', '')), '');
    v_expires_at timestamptz;
    v_detail jsonb := COALESCE(v_payload->'detail', '{}'::jsonb);
    v_ref text := NULLIF(btrim(COALESCE(v_payload->>'refId', '')), '');
    v_grant cbos.credit_grant%ROWTYPE;
    v_existing cbos.credit_grant%ROWTYPE;
    v_account cbos.credit_account%ROWTYPE;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    IF v_source NOT IN ('SUBSCRIPTION', 'CAMPAIGN', 'PACK', 'COMPENSATION', 'MIGRATION') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '发放来源不合法');
    END IF;
    IF v_amount_text !~ '^[0-9]{1,9}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '积分数量不合法');
    END IF;
    v_amount := v_amount_text::bigint;
    IF v_amount < 1 OR v_amount > 100000000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '积分数量超出范围');
    END IF;
    IF v_key !~ '^[A-Za-z0-9_.:-]{1,128}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '幂等键不合法');
    END IF;
    IF jsonb_typeof(v_detail) <> 'object' OR octet_length(v_detail::text) > 8192 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '发放明细不合法');
    END IF;
    IF v_expired_text IS NOT NULL THEN
        IF v_expired_text !~ '^[0-9]{1,16}$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '过期时间不合法');
        END IF;
        v_expires_at := to_timestamp(v_expired_text::bigint / 1000.0);
        IF v_expires_at <= NOW() THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '过期时间必须晚于当前时间');
        END IF;
    END IF;
    INSERT INTO cbos.credit_grant (tenant_id, source, amount, remaining, expires_at, idempotency_key, detail_json)
    VALUES (p_tenant_id, v_source, v_amount, v_amount, v_expires_at, v_key, v_detail)
    ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
    RETURNING * INTO v_grant;
    IF v_grant.id IS NULL THEN
        SELECT * INTO v_existing FROM cbos.credit_grant AS g
        WHERE g.tenant_id = p_tenant_id AND g.idempotency_key = v_key;
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'grantId', v_existing.id, 'source', v_existing.source, 'amount', v_existing.amount,
            'remaining', v_existing.remaining,
            'expiresAt', CASE WHEN v_existing.expires_at IS NULL THEN NULL
                ELSE to_char(v_existing.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END,
            'isIdempotent', true
        ));
    END IF;
    INSERT INTO cbos.credit_account (tenant_id) VALUES (p_tenant_id)
    ON CONFLICT (tenant_id) DO NOTHING;
    UPDATE cbos.credit_account AS a
    SET available = a.available + v_amount, version = a.version + 1, updated_at = NOW()
    WHERE a.tenant_id = p_tenant_id
    RETURNING * INTO v_account;
    INSERT INTO cbos.credit_ledger (tenant_id, grant_id, delta, balance_after, event_type, ref_id, idempotency_key)
    VALUES (p_tenant_id, v_grant.id, v_amount, v_account.available, 'GRANT', v_ref, 'grant:' || v_key)
    ON CONFLICT (tenant_id, idempotency_key) DO NOTHING;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'grantId', v_grant.id, 'source', v_grant.source, 'amount', v_grant.amount,
        'remaining', v_grant.remaining,
        'expiresAt', CASE WHEN v_grant.expires_at IS NULL THEN NULL
            ELSE to_char(v_grant.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END,
        'available', v_account.available, 'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.credit_consume_reserve(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_event text := btrim(COALESCE(v_payload->>'eventType', ''));
    v_units_text text := btrim(COALESCE(v_payload->>'units', ''));
    v_units integer;
    v_ref text := NULLIF(btrim(COALESCE(v_payload->>'refId', '')), '');
    v_key text := btrim(COALESCE(v_payload->>'idempotencyKey', ''));
    v_base bigint;
    v_factor_milli integer;
    v_multiplier numeric := 1;
    v_mult_text text;
    v_unit_milli bigint;
    v_amount bigint;
    v_existing cbos.credit_consumption%ROWTYPE;
    v_created cbos.credit_consumption%ROWTYPE;
    v_account cbos.credit_account%ROWTYPE;
    v_policy cbos.tenant_credit_policy%ROWTYPE;
    v_strategy text := 'STRICT';
    v_limit bigint := 0;
    v_is_enabled boolean := TRUE;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    IF v_event !~ '^[a-z][a-z0-9_]{0,63}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '计费事件不合法');
    END IF;
    IF v_units_text !~ '^[0-9]{1,7}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '用量必须为正整数');
    END IF;
    v_units := v_units_text::integer;
    IF v_units < 1 OR v_units > 1000000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '用量超出范围');
    END IF;
    IF v_key !~ '^[A-Za-z0-9_.:-]{1,128}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '幂等键不合法');
    END IF;
    SELECT * INTO v_existing FROM cbos.credit_consumption AS c
    WHERE c.tenant_id = p_tenant_id AND c.idempotency_key = v_key;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'consumptionId', v_existing.id, 'status', v_existing.status,
            'eventType', v_existing.event_type, 'units', v_existing.units,
            'unitPrice', v_existing.unit_price_milli::numeric / 1000, 'amount', v_existing.amount,
            'isIdempotent', true
        ));
    END IF;
    SELECT * INTO v_policy FROM cbos.tenant_credit_policy AS p WHERE p.tenant_id = p_tenant_id;
    IF FOUND THEN
        v_is_enabled := v_policy.enabled;
        v_strategy := COALESCE(v_policy.shortfall_strategy, 'STRICT');
        v_limit := COALESCE(v_policy.overdraft_limit, 0);
        v_mult_text := v_policy.price_multipliers_json->>v_event;
    END IF;
    IF NOT v_is_enabled THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'consumptionId', NULL, 'status', 'SKIPPED', 'eventType', v_event,
            'units', v_units, 'unitPrice', 0, 'amount', 0, 'isIdempotent', false
        ));
    END IF;
    SELECT c.base_credits, c.complexity_factor_milli INTO v_base, v_factor_milli
    FROM cbos.credit_price_catalog AS c
    WHERE c.event_type = v_event AND c.status = 1;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PRICE_NOT_CONFIGURED', 'message', '功能单价未配置或已停用');
    END IF;
    IF v_mult_text IS NOT NULL AND v_mult_text ~ '^[0-9]{1,2}(\.[0-9]{1,4})?$' THEN
        v_multiplier := v_mult_text::numeric;
        IF v_multiplier < 0.1 OR v_multiplier > 10 THEN
            v_multiplier := 1;
        END IF;
    END IF;
    v_unit_milli := ROUND(v_base::numeric * v_factor_milli::numeric * v_multiplier)::bigint;
    IF v_unit_milli < 0 THEN
        v_unit_milli := 0;
    END IF;
    v_amount := CEIL(v_unit_milli::numeric * v_units / 1000.0)::bigint;
    IF v_amount < 0 THEN
        v_amount := 0;
    END IF;
    INSERT INTO cbos.credit_account (tenant_id) VALUES (p_tenant_id)
    ON CONFLICT (tenant_id) DO NOTHING;
    SELECT * INTO v_account FROM cbos.credit_account AS a WHERE a.tenant_id = p_tenant_id FOR UPDATE;
    IF v_account.available < v_amount THEN
        IF v_strategy = 'STRICT' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INSUFFICIENT_CREDIT', 'message', '积分余额不足',
                'data', jsonb_build_object('required', v_amount, 'available', v_account.available,
                    'shortfall', v_amount - v_account.available));
        ELSIF v_strategy = 'GRACE' AND v_account.available + v_limit < v_amount THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INSUFFICIENT_CREDIT',
                'message', '积分余额不足且超出透支额度',
                'data', jsonb_build_object('required', v_amount, 'available', v_account.available,
                    'overdraftLimit', v_limit));
        END IF;
    END IF;
    INSERT INTO cbos.credit_consumption
        (tenant_id, event_type, units, unit_price_milli, amount, status, ref_id, idempotency_key)
    VALUES (p_tenant_id, v_event, v_units, v_unit_milli, v_amount, 'AUTH', v_ref, v_key)
    ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
    RETURNING * INTO v_created;
    IF v_created.id IS NULL THEN
        SELECT * INTO v_existing FROM cbos.credit_consumption AS c
        WHERE c.tenant_id = p_tenant_id AND c.idempotency_key = v_key;
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'consumptionId', v_existing.id, 'status', v_existing.status,
            'eventType', v_existing.event_type, 'units', v_existing.units,
            'unitPrice', v_existing.unit_price_milli::numeric / 1000, 'amount', v_existing.amount,
            'isIdempotent', true
        ));
    END IF;
    UPDATE cbos.credit_account AS a
    SET available = a.available - v_amount,
        frozen = a.frozen + v_amount,
        version = a.version + 1,
        updated_at = NOW()
    WHERE a.tenant_id = p_tenant_id
    RETURNING * INTO v_account;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'consumptionId', v_created.id, 'status', 'AUTH', 'eventType', v_event,
        'units', v_units, 'unitPrice', v_unit_milli::numeric / 1000, 'amount', v_amount,
        'available', v_account.available, 'frozen', v_account.frozen, 'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.credit_consume_commit(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_id_text text := btrim(COALESCE(v_payload->>'consumptionId', ''));
    v_id bigint := NULL;
    v_key text := NULLIF(btrim(COALESCE(v_payload->>'idempotencyKey', '')), '');
    v_row cbos.credit_consumption%ROWTYPE;
    v_account cbos.credit_account%ROWTYPE;
    v_grant cbos.credit_grant%ROWTYPE;
    v_left bigint;
    v_take bigint;
    v_charged bigint := 0;
    v_ledger_key text;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    IF v_id_text ~ '^[0-9]{1,18}$' THEN
        v_id := v_id_text::bigint;
    END IF;
    IF v_id IS NULL AND v_key IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '缺少消费记录标识');
    END IF;
    IF v_id IS NOT NULL THEN
        SELECT * INTO v_row FROM cbos.credit_consumption AS c
        WHERE c.tenant_id = p_tenant_id AND c.id = v_id FOR UPDATE;
    ELSE
        SELECT * INTO v_row FROM cbos.credit_consumption AS c
        WHERE c.tenant_id = p_tenant_id AND c.idempotency_key = v_key FOR UPDATE;
    END IF;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '消费记录不存在');
    END IF;
    IF v_row.status = 'COMMIT' THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'consumptionId', v_row.id, 'status', 'COMMIT', 'amount', v_row.amount, 'isIdempotent', true
        ));
    END IF;
    IF v_row.status <> 'AUTH' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATUS', 'message', '当前消费状态不允许提交');
    END IF;
    UPDATE cbos.credit_consumption AS c
    SET status = 'COMMIT', updated_at = NOW()
    WHERE c.id = v_row.id;
    UPDATE cbos.credit_account AS a
    SET frozen = GREATEST(a.frozen - v_row.amount, 0),
        version = a.version + 1,
        updated_at = NOW()
    WHERE a.tenant_id = p_tenant_id
    RETURNING * INTO v_account;
    v_left := v_row.amount;
    IF v_left > 0 THEN
        FOR v_grant IN
            SELECT g.* FROM cbos.credit_grant AS g
            WHERE g.tenant_id = p_tenant_id
              AND g.remaining > 0
              AND (g.expires_at IS NULL OR g.expires_at > NOW())
            ORDER BY g.expires_at ASC NULLS LAST,
                CASE g.source
                    WHEN 'SUBSCRIPTION' THEN 1
                    WHEN 'CAMPAIGN' THEN 2
                    WHEN 'PACK' THEN 3
                    WHEN 'COMPENSATION' THEN 4
                    WHEN 'MIGRATION' THEN 5
                    ELSE 6
                END ASC,
                g.id ASC
            FOR UPDATE
        LOOP
            EXIT WHEN v_left <= 0;
            v_take := LEAST(v_grant.remaining, v_left);
            UPDATE cbos.credit_grant AS g
            SET remaining = g.remaining - v_take
            WHERE g.id = v_grant.id;
            v_ledger_key := 'commit:' || v_row.idempotency_key || ':' || v_grant.id::text;
            INSERT INTO cbos.credit_ledger
                (tenant_id, grant_id, delta, balance_after, event_type, ref_id, idempotency_key)
            VALUES (p_tenant_id, v_grant.id, -v_take, v_account.available, 'COMMIT', v_row.ref_id, v_ledger_key)
            ON CONFLICT (tenant_id, idempotency_key) DO NOTHING;
            v_left := v_left - v_take;
            v_charged := v_charged + v_take;
        END LOOP;
        IF v_left > 0 THEN
            v_ledger_key := 'commit:' || v_row.idempotency_key || ':shortfall';
            INSERT INTO cbos.credit_ledger
                (tenant_id, grant_id, delta, balance_after, event_type, ref_id, idempotency_key)
            VALUES (p_tenant_id, NULL, -v_left, v_account.available, 'COMMIT', v_row.ref_id, v_ledger_key)
            ON CONFLICT (tenant_id, idempotency_key) DO NOTHING;
        END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'consumptionId', v_row.id, 'status', 'COMMIT', 'amount', v_row.amount,
        'charged', v_charged, 'shortfall', v_left,
        'available', v_account.available, 'frozen', v_account.frozen, 'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.credit_consume_release(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_id_text text := btrim(COALESCE(v_payload->>'consumptionId', ''));
    v_id bigint := NULL;
    v_key text := NULLIF(btrim(COALESCE(v_payload->>'idempotencyKey', '')), '');
    v_row cbos.credit_consumption%ROWTYPE;
    v_account cbos.credit_account%ROWTYPE;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    IF v_id_text ~ '^[0-9]{1,18}$' THEN
        v_id := v_id_text::bigint;
    END IF;
    IF v_id IS NULL AND v_key IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '缺少消费记录标识');
    END IF;
    IF v_id IS NOT NULL THEN
        SELECT * INTO v_row FROM cbos.credit_consumption AS c
        WHERE c.tenant_id = p_tenant_id AND c.id = v_id FOR UPDATE;
    ELSE
        SELECT * INTO v_row FROM cbos.credit_consumption AS c
        WHERE c.tenant_id = p_tenant_id AND c.idempotency_key = v_key FOR UPDATE;
    END IF;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '消费记录不存在');
    END IF;
    IF v_row.status = 'ROLLBACK' THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'consumptionId', v_row.id, 'status', 'ROLLBACK', 'amount', v_row.amount, 'isIdempotent', true
        ));
    END IF;
    IF v_row.status <> 'AUTH' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATUS', 'message', '当前消费状态不允许释放');
    END IF;
    UPDATE cbos.credit_consumption AS c
    SET status = 'ROLLBACK', updated_at = NOW()
    WHERE c.id = v_row.id;
    UPDATE cbos.credit_account AS a
    SET frozen = GREATEST(a.frozen - v_row.amount, 0),
        available = a.available + v_row.amount,
        version = a.version + 1,
        updated_at = NOW()
    WHERE a.tenant_id = p_tenant_id
    RETURNING * INTO v_account;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'consumptionId', v_row.id, 'status', 'ROLLBACK', 'amount', v_row.amount,
        'available', COALESCE(v_account.available, 0), 'frozen', COALESCE(v_account.frozen, 0),
        'isIdempotent', false
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.credit_balance_get(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'available', COALESCE((SELECT a.available FROM cbos.credit_account AS a WHERE a.tenant_id = p_tenant_id), 0),
        'frozen', COALESCE((SELECT a.frozen FROM cbos.credit_account AS a WHERE a.tenant_id = p_tenant_id), 0),
        'consumedThisMonth', COALESCE((
            SELECT SUM(c.amount)::bigint FROM cbos.credit_consumption AS c
            WHERE c.tenant_id = p_tenant_id AND c.status = 'COMMIT'
              AND c.created_at >= date_trunc('month', NOW())
        ), 0),
        'updatedAt', (
            SELECT to_char(a.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            FROM cbos.credit_account AS a WHERE a.tenant_id = p_tenant_id
        )
    )
$$;

CREATE OR REPLACE FUNCTION public.credit_policy_get(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(
        (SELECT jsonb_build_object(
            'enabled', p.enabled,
            'shortfallStrategy', p.shortfall_strategy,
            'overdraftLimit', p.overdraft_limit,
            'alertThresholds', p.alert_thresholds,
            'priceMultipliers', p.price_multipliers_json,
            'updatedAt', to_char(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) FROM cbos.tenant_credit_policy AS p WHERE p.tenant_id = p_tenant_id),
        jsonb_build_object(
            'enabled', true, 'shortfallStrategy', 'STRICT', 'overdraftLimit', 0,
            'alertThresholds', '[80, 50, 20]'::jsonb, 'priceMultipliers', '{}'::jsonb,
            'updatedAt', NULL
        )
    )
$$;

CREATE OR REPLACE FUNCTION public.credit_policy_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_row cbos.tenant_credit_policy%ROWTYPE;
    v_enabled boolean := TRUE;
    v_strategy text := 'STRICT';
    v_limit bigint := 0;
    v_alerts jsonb := '[80, 50, 20]'::jsonb;
    v_mult jsonb := '{}'::jsonb;
    v_limit_text text;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    SELECT * INTO v_row FROM cbos.tenant_credit_policy AS p WHERE p.tenant_id = p_tenant_id;
    IF FOUND THEN
        v_enabled := v_row.enabled;
        v_strategy := v_row.shortfall_strategy;
        v_limit := v_row.overdraft_limit;
        v_alerts := v_row.alert_thresholds;
        v_mult := v_row.price_multipliers_json;
    END IF;
    IF v_payload ? 'enabled' THEN
        IF jsonb_typeof(v_payload->'enabled') <> 'boolean' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '启用开关不合法');
        END IF;
        v_enabled := (v_payload->>'enabled')::boolean;
    END IF;
    IF v_payload ? 'shortfallStrategy' THEN
        v_strategy := upper(btrim(COALESCE(v_payload->>'shortfallStrategy', '')));
        IF v_strategy NOT IN ('STRICT', 'DEGRADED', 'GRACE') THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '不足策略不合法');
        END IF;
    END IF;
    IF v_payload ? 'overdraftLimit' THEN
        v_limit_text := btrim(COALESCE(v_payload->>'overdraftLimit', ''));
        IF v_limit_text !~ '^[0-9]{1,9}$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '透支额度不合法');
        END IF;
        v_limit := v_limit_text::bigint;
        IF v_limit > 100000000 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '透支额度超出上限');
        END IF;
    END IF;
    IF v_payload ? 'alertThresholds' THEN
        v_alerts := v_payload->'alertThresholds';
        IF jsonb_typeof(v_alerts) <> 'array' OR jsonb_array_length(v_alerts) > 10
            OR EXISTS (
                SELECT 1 FROM jsonb_array_elements(v_alerts) AS e
                WHERE jsonb_typeof(e) <> 'number' OR (e #>> '{}')::numeric NOT BETWEEN 1 AND 100
            ) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '预警阈值须为 1~100 的数字数组');
        END IF;
    END IF;
    IF v_payload ? 'priceMultipliers' THEN
        v_mult := v_payload->'priceMultipliers';
        IF jsonb_typeof(v_mult) <> 'object'
            OR (SELECT count(*) FROM jsonb_object_keys(v_mult)) > 50
            OR EXISTS (
                SELECT 1 FROM jsonb_each(v_mult) AS e(key, value)
                WHERE e.key !~ '^[a-z][a-z0-9_]{0,63}$'
                   OR jsonb_typeof(e.value) <> 'number'
                   OR (e.value #>> '{}')::numeric NOT BETWEEN 0.1 AND 10
            ) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '单价倍率不合法');
        END IF;
    END IF;
    INSERT INTO cbos.tenant_credit_policy
        (tenant_id, enabled, shortfall_strategy, overdraft_limit, alert_thresholds, price_multipliers_json)
    VALUES (p_tenant_id, v_enabled, v_strategy, v_limit, v_alerts, v_mult)
    ON CONFLICT (tenant_id) DO UPDATE
    SET enabled = EXCLUDED.enabled,
        shortfall_strategy = EXCLUDED.shortfall_strategy,
        overdraft_limit = EXCLUDED.overdraft_limit,
        alert_thresholds = EXCLUDED.alert_thresholds,
        price_multipliers_json = EXCLUDED.price_multipliers_json,
        updated_at = NOW()
    RETURNING * INTO v_row;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'enabled', v_row.enabled, 'shortfallStrategy', v_row.shortfall_strategy,
        'overdraftLimit', v_row.overdraft_limit, 'alertThresholds', v_row.alert_thresholds,
        'priceMultipliers', v_row.price_multipliers_json,
        'updatedAt', to_char(v_row.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.credit_price_catalog_list()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE(jsonb_agg(jsonb_build_object(
        'eventType', c.event_type,
        'baseCredits', c.base_credits,
        'complexityFactorMilli', c.complexity_factor_milli,
        'status', c.status,
        'updatedAt', to_char(c.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY c.event_type), '[]'::jsonb))
    FROM cbos.credit_price_catalog AS c
$$;

CREATE OR REPLACE FUNCTION public.credit_pack_list()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE(jsonb_agg(jsonb_build_object(
        'code', p.code, 'name', p.name, 'amount', p.amount,
        'priceCents', p.price_cents, 'validityDays', p.validity_days,
        'minTier', p.min_tier, 'status', p.status
    ) ORDER BY p.price_cents ASC, p.id ASC), '[]'::jsonb))
    FROM cbos.credit_pack AS p
$$;

REVOKE ALL ON FUNCTION public.credit_grant(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.credit_consume_reserve(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.credit_consume_commit(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.credit_consume_release(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.credit_balance_get(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.credit_policy_get(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.credit_policy_upsert(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.credit_price_catalog_list() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.credit_pack_list() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.credit_grant(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.credit_consume_reserve(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.credit_consume_commit(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.credit_consume_release(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.credit_balance_get(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.credit_policy_get(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.credit_policy_upsert(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.credit_price_catalog_list() TO service_role;
GRANT EXECUTE ON FUNCTION public.credit_pack_list() TO service_role;
