-- ============================================================================
-- 0015_member_rpc：会员域 RPC（客户识别/建档、钱包快照、三条账本入账与流水分页）
-- 复用约定：云函数经 RdbService.rpc 调用；p_tenant_id 由服务端身份推导传入，禁止客户端直传。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC，仅授 service_role；
--       每条账本 apply 以客户行锁串行化、以 (order_id, type, refund_no) 唯一索引幂等，
--       储值/积分/成长值变动后余额不得为负；手机号等敏感字段在应用层加密后传入。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行；表与序列授权幂等。
-- ============================================================================

CREATE OR REPLACE FUNCTION public._member_customer_json(p_customer cbos.customer)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', p_customer.id,
        'openid', p_customer.openid,
        'unionId', p_customer.union_id,
        'nickname', p_customer.nickname,
        'avatar', p_customer.avatar,
        'phone', p_customer.phone,
        'birthday', CASE WHEN p_customer.birthday IS NULL THEN NULL ELSE to_char(p_customer.birthday, 'YYYY-MM-DD') END,
        'status', p_customer.status,
        'createdAt', FLOOR(EXTRACT(EPOCH FROM p_customer.created_at) * 1000)::bigint,
        'updatedAt', FLOOR(EXTRACT(EPOCH FROM p_customer.updated_at) * 1000)::bigint
    )
$$;

CREATE OR REPLACE FUNCTION public.member_customer_resolve(p_tenant_id bigint, p_openid text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT public._member_customer_json(c)
    FROM cbos.customer AS c
    WHERE c.tenant_id = p_tenant_id AND c.openid = p_openid
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.member_customer_upsert(
    p_tenant_id bigint,
    p_openid text,
    p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_status smallint;
    v_birthday date;
    v_customer cbos.customer%ROWTYPE;
BEGIN
    IF p_openid IS NULL OR p_openid !~ '^[A-Za-z0-9_-]{1,64}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_OPENID');
    END IF;
    IF v_payload ? 'status' THEN
        IF COALESCE(v_payload->>'status', '') !~ '^[01]$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATUS');
        END IF;
        v_status := (v_payload->>'status')::smallint;
    ELSE
        v_status := 1;
    END IF;
    IF v_payload ? 'birthday' AND COALESCE(v_payload->>'birthday', '') <> '' THEN
        IF v_payload->>'birthday' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_BIRTHDAY');
        END IF;
        BEGIN
            v_birthday := (v_payload->>'birthday')::date;
        EXCEPTION WHEN others THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_BIRTHDAY');
        END;
    END IF;

    INSERT INTO cbos.customer (tenant_id, openid, union_id, nickname, avatar, phone, birthday, status)
    VALUES (
        p_tenant_id,
        p_openid,
        NULLIF(v_payload->>'unionId', ''),
        COALESCE(v_payload->>'nickname', ''),
        NULLIF(v_payload->>'avatar', ''),
        NULLIF(v_payload->>'phone', ''),
        v_birthday,
        v_status
    )
    ON CONFLICT (tenant_id, openid) DO UPDATE SET
        union_id = COALESCE(EXCLUDED.union_id, cbos.customer.union_id),
        nickname = CASE WHEN EXCLUDED.nickname <> '' THEN EXCLUDED.nickname ELSE cbos.customer.nickname END,
        avatar = COALESCE(EXCLUDED.avatar, cbos.customer.avatar),
        phone = COALESCE(EXCLUDED.phone, cbos.customer.phone),
        birthday = COALESCE(EXCLUDED.birthday, cbos.customer.birthday),
        status = CASE WHEN v_payload ? 'status' THEN v_status ELSE cbos.customer.status END,
        updated_at = NOW()
    RETURNING * INTO v_customer;

    RETURN jsonb_build_object('ok', true, 'item', public._member_customer_json(v_customer));
END;
$$;

CREATE OR REPLACE FUNCTION public.member_customer_list(
    p_tenant_id bigint,
    p_keyword text,
    p_limit integer,
    p_offset integer
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH filtered AS (
        SELECT c.*
        FROM cbos.customer AS c
        WHERE c.tenant_id = p_tenant_id
          AND (
              COALESCE(p_keyword, '') = ''
              OR strpos(lower(c.openid), lower(p_keyword)) > 0
              OR strpos(lower(c.nickname), lower(p_keyword)) > 0
          )
    ), paged AS (
        SELECT *
        FROM filtered
        ORDER BY created_at DESC, id DESC
        LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 100))
        OFFSET GREATEST(COALESCE(p_offset, 0), 0)
    )
    SELECT jsonb_build_object(
        'total', (SELECT count(*) FROM filtered),
        'list', COALESCE((
            SELECT jsonb_agg(public._member_customer_json(p) ORDER BY p.created_at DESC, p.id DESC)
            FROM paged AS p
        ), '[]'::jsonb)
    )
$$;

CREATE OR REPLACE FUNCTION public.member_wallet_get(p_tenant_id bigint, p_customer_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'customerId', w.customer_id,
        'balanceCents', w.balance_cents,
        'bonusBalanceCents', w.bonus_balance_cents,
        'version', w.version,
        'updatedAt', FLOOR(EXTRACT(EPOCH FROM w.updated_at) * 1000)::bigint
    )
    FROM cbos.member_wallet AS w
    WHERE w.tenant_id = p_tenant_id AND w.customer_id = p_customer_id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.member_growth_apply(
    p_tenant_id bigint,
    p_customer_id bigint,
    p_order_id bigint,
    p_type text,
    p_change_amount bigint,
    p_refund_no text,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_existing cbos.member_growth_log%ROWTYPE;
    v_before bigint;
    v_after bigint;
    v_id bigint;
    v_refund text := NULLIF(btrim(COALESCE(p_refund_no, '')), '');
    v_operator text := LEFT(NULLIF(btrim(COALESCE(p_operator, '')), ''), 128);
BEGIN
    IF p_type IS NULL OR p_type NOT IN ('EARN', 'REFUND_REVERSE', 'ADJUST') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TYPE');
    END IF;
    IF p_change_amount IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_AMOUNT');
    END IF;
    PERFORM 1 FROM cbos.customer AS c
    WHERE c.id = p_customer_id AND c.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND');
    END IF;
    IF p_order_id IS NOT NULL THEN
        SELECT * INTO v_existing FROM cbos.member_growth_log AS l
        WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id
          AND l.order_id = p_order_id AND l.type = p_type
          AND COALESCE(l.refund_no, '') = COALESCE(v_refund, '')
        LIMIT 1;
        IF FOUND THEN
            RETURN jsonb_build_object(
                'ok', true, 'idempotent', true, 'ledgerId', v_existing.id,
                'beforeAmount', v_existing.before_amount, 'afterAmount', v_existing.after_amount
            );
        END IF;
    END IF;
    SELECT COALESCE((
        SELECT l.after_amount FROM cbos.member_growth_log AS l
        WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id
        ORDER BY l.id DESC LIMIT 1
    ), 0) INTO v_before;
    v_after := v_before + p_change_amount;
    IF v_after < 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INSUFFICIENT');
    END IF;
    INSERT INTO cbos.member_growth_log
        (tenant_id, customer_id, order_id, refund_no, type, change_amount, before_amount, after_amount, operator)
    VALUES
        (p_tenant_id, p_customer_id, p_order_id, v_refund, p_type, p_change_amount, v_before, v_after, v_operator)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object(
        'ok', true, 'idempotent', false, 'ledgerId', v_id,
        'changeAmount', p_change_amount, 'beforeAmount', v_before, 'afterAmount', v_after
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.member_point_apply(
    p_tenant_id bigint,
    p_customer_id bigint,
    p_order_id bigint,
    p_type text,
    p_change_amount bigint,
    p_valid_until timestamptz,
    p_refund_no text,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_existing cbos.member_point_log%ROWTYPE;
    v_before bigint;
    v_after bigint;
    v_id bigint;
    v_refund text := NULLIF(btrim(COALESCE(p_refund_no, '')), '');
    v_operator text := LEFT(NULLIF(btrim(COALESCE(p_operator, '')), ''), 128);
BEGIN
    IF p_type IS NULL OR p_type NOT IN ('EARN', 'USE', 'EXPIRE', 'REFUND_REVERSE', 'ADJUST') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TYPE');
    END IF;
    IF p_change_amount IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_AMOUNT');
    END IF;
    PERFORM 1 FROM cbos.customer AS c
    WHERE c.id = p_customer_id AND c.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND');
    END IF;
    IF p_order_id IS NOT NULL THEN
        SELECT * INTO v_existing FROM cbos.member_point_log AS l
        WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id
          AND l.order_id = p_order_id AND l.type = p_type
          AND COALESCE(l.refund_no, '') = COALESCE(v_refund, '')
        LIMIT 1;
        IF FOUND THEN
            RETURN jsonb_build_object(
                'ok', true, 'idempotent', true, 'ledgerId', v_existing.id,
                'beforeAmount', v_existing.before_amount, 'afterAmount', v_existing.after_amount
            );
        END IF;
    END IF;
    SELECT COALESCE((
        SELECT l.after_amount FROM cbos.member_point_log AS l
        WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id
        ORDER BY l.id DESC LIMIT 1
    ), 0) INTO v_before;
    v_after := v_before + p_change_amount;
    IF v_after < 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INSUFFICIENT');
    END IF;
    INSERT INTO cbos.member_point_log
        (tenant_id, customer_id, order_id, refund_no, type, change_amount, before_amount, after_amount, valid_until, operator)
    VALUES
        (p_tenant_id, p_customer_id, p_order_id, v_refund, p_type, p_change_amount, v_before, v_after, p_valid_until, v_operator)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object(
        'ok', true, 'idempotent', false, 'ledgerId', v_id,
        'changeAmount', p_change_amount, 'beforeAmount', v_before, 'afterAmount', v_after
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.member_wallet_apply(
    p_tenant_id bigint,
    p_customer_id bigint,
    p_order_id bigint,
    p_type text,
    p_amount_cents bigint,
    p_bonus_amount_cents bigint,
    p_refund_no text,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_wallet cbos.member_wallet%ROWTYPE;
    v_existing cbos.member_wallet_ledger%ROWTYPE;
    v_amount bigint := COALESCE(p_amount_cents, 0);
    v_bonus bigint := COALESCE(p_bonus_amount_cents, 0);
    v_balance bigint;
    v_bonus_balance bigint;
    v_id bigint;
    v_refund text := NULLIF(btrim(COALESCE(p_refund_no, '')), '');
    v_operator text := LEFT(NULLIF(btrim(COALESCE(p_operator, '')), ''), 128);
BEGIN
    IF p_type IS NULL OR p_type NOT IN ('RECHARGE', 'CONSUME', 'REFUND', 'BONUS', 'ADJUST', 'REVERSE') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TYPE');
    END IF;
    IF p_amount_cents IS NULL AND p_bonus_amount_cents IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_AMOUNT');
    END IF;
    IF v_amount = 0 AND v_bonus = 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_AMOUNT');
    END IF;
    PERFORM 1 FROM cbos.customer AS c
    WHERE c.id = p_customer_id AND c.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND');
    END IF;
    INSERT INTO cbos.member_wallet (tenant_id, customer_id)
    VALUES (p_tenant_id, p_customer_id)
    ON CONFLICT (tenant_id, customer_id) DO NOTHING;
    SELECT * INTO v_wallet FROM cbos.member_wallet AS w
    WHERE w.tenant_id = p_tenant_id AND w.customer_id = p_customer_id FOR UPDATE;
    IF p_order_id IS NOT NULL THEN
        SELECT * INTO v_existing FROM cbos.member_wallet_ledger AS l
        WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id
          AND l.order_id = p_order_id AND l.type = p_type
          AND COALESCE(l.refund_no, '') = COALESCE(v_refund, '')
        LIMIT 1;
        IF FOUND THEN
            RETURN jsonb_build_object(
                'ok', true, 'idempotent', true, 'ledgerId', v_existing.id,
                'balanceCents', v_wallet.balance_cents, 'bonusBalanceCents', v_wallet.bonus_balance_cents,
                'version', v_wallet.version
            );
        END IF;
    END IF;
    v_balance := v_wallet.balance_cents + v_amount;
    v_bonus_balance := v_wallet.bonus_balance_cents + v_bonus;
    IF v_balance < 0 OR v_bonus_balance < 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INSUFFICIENT_BALANCE');
    END IF;
    UPDATE cbos.member_wallet AS w
    SET balance_cents = v_balance,
        bonus_balance_cents = v_bonus_balance,
        version = w.version + 1,
        updated_at = NOW()
    WHERE w.id = v_wallet.id
    RETURNING * INTO v_wallet;
    INSERT INTO cbos.member_wallet_ledger
        (tenant_id, customer_id, order_id, refund_no, type, amount_cents, bonus_amount_cents,
         before_balance_cents, after_balance_cents, before_bonus_cents, after_bonus_cents, operator)
    VALUES
        (p_tenant_id, p_customer_id, p_order_id, v_refund, p_type, v_amount, v_bonus,
         v_wallet.balance_cents - v_amount, v_wallet.balance_cents,
         v_wallet.bonus_balance_cents - v_bonus, v_wallet.bonus_balance_cents, v_operator)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object(
        'ok', true, 'idempotent', false, 'ledgerId', v_id,
        'balanceCents', v_wallet.balance_cents, 'bonusBalanceCents', v_wallet.bonus_balance_cents,
        'version', v_wallet.version
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.member_ledger_list(
    p_tenant_id bigint,
    p_customer_id bigint,
    p_ledger text,
    p_limit integer,
    p_offset integer
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 20), 100));
    v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
    v_total bigint;
    v_list jsonb;
BEGIN
    IF p_ledger = 'growth' THEN
        SELECT count(*) INTO v_total FROM cbos.member_growth_log AS l
        WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id;
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id', t.id, 'orderId', t.order_id, 'refundNo', t.refund_no, 'type', t.type,
            'changeAmount', t.change_amount, 'beforeAmount', t.before_amount, 'afterAmount', t.after_amount,
            'operator', t.operator, 'createdAt', FLOOR(EXTRACT(EPOCH FROM t.created_at) * 1000)::bigint
        ) ORDER BY t.created_at DESC, t.id DESC), '[]'::jsonb) INTO v_list
        FROM (
            SELECT * FROM cbos.member_growth_log AS l
            WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id
            ORDER BY l.created_at DESC, l.id DESC LIMIT v_limit OFFSET v_offset
        ) AS t;
    ELSIF p_ledger = 'point' THEN
        SELECT count(*) INTO v_total FROM cbos.member_point_log AS l
        WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id;
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id', t.id, 'orderId', t.order_id, 'refundNo', t.refund_no, 'type', t.type,
            'changeAmount', t.change_amount, 'beforeAmount', t.before_amount, 'afterAmount', t.after_amount,
            'validUntil', CASE WHEN t.valid_until IS NULL THEN NULL ELSE FLOOR(EXTRACT(EPOCH FROM t.valid_until) * 1000)::bigint END,
            'operator', t.operator, 'createdAt', FLOOR(EXTRACT(EPOCH FROM t.created_at) * 1000)::bigint
        ) ORDER BY t.created_at DESC, t.id DESC), '[]'::jsonb) INTO v_list
        FROM (
            SELECT * FROM cbos.member_point_log AS l
            WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id
            ORDER BY l.created_at DESC, l.id DESC LIMIT v_limit OFFSET v_offset
        ) AS t;
    ELSIF p_ledger = 'wallet' THEN
        SELECT count(*) INTO v_total FROM cbos.member_wallet_ledger AS l
        WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id;
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id', t.id, 'orderId', t.order_id, 'refundNo', t.refund_no, 'type', t.type,
            'amountCents', t.amount_cents, 'bonusAmountCents', t.bonus_amount_cents,
            'beforeBalanceCents', t.before_balance_cents, 'afterBalanceCents', t.after_balance_cents,
            'beforeBonusCents', t.before_bonus_cents, 'afterBonusCents', t.after_bonus_cents,
            'operator', t.operator, 'createdAt', FLOOR(EXTRACT(EPOCH FROM t.created_at) * 1000)::bigint
        ) ORDER BY t.created_at DESC, t.id DESC), '[]'::jsonb) INTO v_list
        FROM (
            SELECT * FROM cbos.member_wallet_ledger AS l
            WHERE l.tenant_id = p_tenant_id AND l.customer_id = p_customer_id
            ORDER BY l.created_at DESC, l.id DESC LIMIT v_limit OFFSET v_offset
        ) AS t;
    ELSE
        RETURN jsonb_build_object('total', 0, 'list', '[]'::jsonb, 'code', 'INVALID_LEDGER');
    END IF;
    RETURN jsonb_build_object('total', v_total, 'list', v_list);
END;
$$;

REVOKE ALL ON FUNCTION public._member_customer_json(cbos.customer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.member_customer_resolve(bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.member_customer_upsert(bigint, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.member_customer_list(bigint, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.member_wallet_get(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.member_growth_apply(bigint, bigint, bigint, text, bigint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.member_point_apply(bigint, bigint, bigint, text, bigint, timestamptz, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.member_wallet_apply(bigint, bigint, bigint, text, bigint, bigint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.member_ledger_list(bigint, bigint, text, integer, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.member_customer_resolve(bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.member_customer_upsert(bigint, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.member_customer_list(bigint, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.member_wallet_get(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.member_growth_apply(bigint, bigint, bigint, text, bigint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.member_point_apply(bigint, bigint, bigint, text, bigint, timestamptz, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.member_wallet_apply(bigint, bigint, bigint, text, bigint, bigint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.member_ledger_list(bigint, bigint, text, integer, integer) TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    cbos.customer, cbos.member_level, cbos.member_growth_log, cbos.member_point_log,
    cbos.member_wallet, cbos.member_wallet_ledger, cbos.member_consent TO service_role;
GRANT USAGE, SELECT ON SEQUENCE
    cbos.customer_id_seq, cbos.member_level_id_seq, cbos.member_growth_log_id_seq,
    cbos.member_point_log_id_seq, cbos.member_wallet_id_seq, cbos.member_wallet_ledger_id_seq,
    cbos.member_consent_id_seq TO service_role;
