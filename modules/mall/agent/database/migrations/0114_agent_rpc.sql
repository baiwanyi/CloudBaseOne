-- ============================================================================
-- 0063_agent_rpc：代理商等级、团队、计佣冲正与提现审核 RPC
-- 约定：计佣按订单销售记录的 amount_cents 与代理商等级千分比计算， commissions 唯一键幂等；
--       订单取消/退款时冲正佣金；提现申请校验可提现余额，审核双人分离并写 audit_diff_json。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.agent_level_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_code TEXT := NULLIF(btrim(COALESCE(p_payload->>'code', '')), '');
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_min BIGINT := COALESCE(NULLIF(p_payload->>'minSalesCents', '')::bigint, 0);
    v_rate INTEGER := COALESCE(NULLIF(p_payload->>'commissionRateMilli', '')::integer, 0);
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
    v_id BIGINT;
BEGIN
    IF v_code IS NULL OR v_code !~ '^[A-Za-z0-9_-]{2,32}$' OR v_name = '' OR char_length(v_name) > 64
       OR v_min < 0 OR v_rate < 0 OR v_rate > 1000 OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '代理等级参数不合法');
    END IF;
    INSERT INTO cbos.agent_level (tenant_id, code, name, min_sales_cents, commission_rate_milli, status)
    VALUES (p_tenant_id, v_code, v_name, v_min, v_rate, v_status)
    ON CONFLICT (tenant_id, code) DO UPDATE
        SET name = EXCLUDED.name, min_sales_cents = EXCLUDED.min_sales_cents,
            commission_rate_milli = EXCLUDED.commission_rate_milli, status = EXCLUDED.status, updated_at = NOW()
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'code', v_code));
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_level_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', l.id, 'code', l.code, 'name', l.name,
            'minSalesCents', l.min_sales_cents, 'commissionRateMilli', l.commission_rate_milli, 'status', l.status
        ) ORDER BY l.min_sales_cents ASC, l.id ASC)
        FROM cbos.agent_level AS l WHERE l.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.agent_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_no TEXT := NULLIF(btrim(COALESCE(p_payload->>'agentNo', '')), '');
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_level_id BIGINT := NULLIF(p_payload->>'levelId', '')::bigint;
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
    v_id BIGINT;
BEGIN
    IF v_no IS NULL OR v_no !~ '^[A-Za-z0-9_-]{2,32}$' OR v_name = '' OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '代理商参数不合法');
    END IF;
    IF v_level_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM cbos.agent_level AS l WHERE l.id = v_level_id AND l.tenant_id = p_tenant_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '代理等级不存在');
    END IF;
    INSERT INTO cbos.agent (tenant_id, agent_no, name, phone, level_id, status)
    VALUES (p_tenant_id, v_no, v_name, NULLIF(btrim(COALESCE(p_payload->>'phone', '')), ''), v_level_id, v_status)
    ON CONFLICT (tenant_id, agent_no) DO UPDATE
        SET name = EXCLUDED.name, phone = EXCLUDED.phone, level_id = EXCLUDED.level_id,
            status = EXCLUDED.status, updated_at = NOW()
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'agentNo', v_no));
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', a.id, 'agentNo', a.agent_no, 'name', a.name, 'levelId', a.level_id, 'status', a.status
        ) ORDER BY a.id DESC)
        FROM cbos.agent AS a WHERE a.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.agent_team_bind(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_parent BIGINT := NULLIF(p_payload->>'parentAgentId', '')::bigint;
    v_child BIGINT := NULLIF(p_payload->>'childAgentId', '')::bigint;
BEGIN
    IF v_parent IS NULL OR v_child IS NULL OR v_parent = v_child THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '团队关系参数不合法');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM cbos.agent WHERE tenant_id = p_tenant_id AND id = v_parent AND status = 1)
       OR NOT EXISTS (SELECT 1 FROM cbos.agent WHERE tenant_id = p_tenant_id AND id = v_child AND status = 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '代理商不存在或未启用');
    END IF;
    INSERT INTO cbos.agent_team_relation (tenant_id, parent_agent_id, child_agent_id)
    VALUES (p_tenant_id, v_parent, v_child)
    ON CONFLICT (tenant_id, parent_agent_id, child_agent_id) DO NOTHING;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('parentAgentId', v_parent, 'childAgentId', v_child));
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_team_list(p_tenant_id bigint, p_agent_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('parentAgentId', r.parent_agent_id, 'childAgentId', r.child_agent_id) ORDER BY r.id)
        FROM cbos.agent_team_relation AS r
        WHERE r.tenant_id = p_tenant_id AND (p_agent_id IS NULL OR r.parent_agent_id = p_agent_id OR r.child_agent_id = p_agent_id)
    ), '[]'::jsonb))
$$;

-- 按订单计佣：唯一键幂等，比例来自代理商等级千分比
CREATE OR REPLACE FUNCTION public.agent_commission_apply(p_tenant_id bigint, p_order_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_sale cbos.agent_sales_records%ROWTYPE;
    v_existing cbos.agent_commission%ROWTYPE;
    v_rate INTEGER := 0;
    v_commission BIGINT;
    v_id BIGINT;
BEGIN
    SELECT * INTO v_sale FROM cbos.agent_sales_records AS s
    WHERE s.tenant_id = p_tenant_id AND s.order_id = p_order_id ORDER BY s.id DESC LIMIT 1;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '订单代理商销售记录不存在');
    END IF;
    SELECT * INTO v_existing FROM cbos.agent_commission AS c
    WHERE c.tenant_id = p_tenant_id AND c.order_id = p_order_id AND c.agent_id = v_sale.agent_id;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_existing.id, 'commissionCents', v_existing.commission_cents, 'isIdempotent', true
        ));
    END IF;
    SELECT COALESCE(l.commission_rate_milli, 0) INTO v_rate
    FROM cbos.agent AS a LEFT JOIN cbos.agent_level AS l
      ON l.id = a.level_id AND l.tenant_id = a.tenant_id AND l.status = 1
    WHERE a.id = v_sale.agent_id AND a.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '代理商不存在');
    END IF;
    v_commission := round(v_sale.amount_cents::numeric * v_rate / 1000.0)::bigint;
    INSERT INTO cbos.agent_commission
        (tenant_id, agent_id, order_id, amount_cents, rate_milli, commission_cents, status)
    VALUES (p_tenant_id, v_sale.agent_id, p_order_id, v_sale.amount_cents, v_rate, v_commission, 0)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'commissionCents', v_commission, 'isIdempotent', false
    ));
END;
$$;

-- 订单取消/退款冲正佣金
CREATE OR REPLACE FUNCTION public.agent_commission_reverse(p_tenant_id bigint, p_order_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    UPDATE cbos.agent_commission AS c
       SET status = 2, updated_at = NOW()
     WHERE c.tenant_id = p_tenant_id AND c.order_id = p_order_id AND c.status = 0;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('orderId', p_order_id, 'reversed', FOUND));
END;
$$;

-- 提现申请：按未冲正佣金扣除已有申请与已通过提现，防止超额提现
CREATE OR REPLACE FUNCTION public.agent_withdraw_apply(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_agent_id BIGINT := NULLIF(p_payload->>'agentId', '')::bigint;
    v_amount BIGINT := NULLIF(p_payload->>'amountCents', '')::bigint;
    v_apply_by TEXT := LEFT(btrim(COALESCE(p_payload->>'applyBy', '')), 128);
    v_earned BIGINT := 0;
    v_withdrawn BIGINT := 0;
    v_id BIGINT;
BEGIN
    IF v_agent_id IS NULL OR v_amount IS NULL OR v_amount <= 0 OR v_apply_by = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '提现参数不合法');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM cbos.agent WHERE tenant_id = p_tenant_id AND id = v_agent_id AND status = 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '代理商不存在或未启用');
    END IF;
    SELECT COALESCE(SUM(commission_cents), 0) INTO v_earned FROM cbos.agent_commission
    WHERE tenant_id = p_tenant_id AND agent_id = v_agent_id AND status IN (0, 1);
    SELECT COALESCE(SUM(amount_cents), 0) INTO v_withdrawn FROM cbos.agent_withdraw
    WHERE tenant_id = p_tenant_id AND agent_id = v_agent_id AND status IN (0, 1);
    IF v_amount > v_earned - v_withdrawn THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INSUFFICIENT', 'message', '可提现余额不足');
    END IF;
    INSERT INTO cbos.agent_withdraw (tenant_id, agent_id, amount_cents, status, apply_by)
    VALUES (p_tenant_id, v_agent_id, v_amount, 0, v_apply_by)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'amountCents', v_amount));
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_withdraw_audit(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_approved BOOLEAN := COALESCE(NULLIF(p_payload->>'approved', '')::boolean, FALSE);
    v_audit_by TEXT := LEFT(btrim(COALESCE(p_payload->>'auditBy', '')), 128);
    v_row cbos.agent_withdraw%ROWTYPE;
BEGIN
    IF v_id IS NULL OR v_audit_by = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '审核参数不完整');
    END IF;
    SELECT * INTO v_row FROM cbos.agent_withdraw AS w
    WHERE w.tenant_id = p_tenant_id AND w.id = v_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '提现单不存在');
    END IF;
    IF v_row.status <> 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '提现单当前状态不允许审核');
    END IF;
    IF v_row.apply_by = v_audit_by THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '申请人与审批人不得为同一账号');
    END IF;
    UPDATE cbos.agent_withdraw AS w
       SET status = CASE WHEN v_approved THEN 1 ELSE 2 END, audit_by = v_audit_by, audited_at = NOW(),
           audit_diff_json = jsonb_build_object(
               'before', jsonb_build_object('status', 0),
               'after', jsonb_build_object('status', CASE WHEN v_approved THEN 1 ELSE 2 END, 'auditBy', v_audit_by)
           )
     WHERE w.id = v_id AND w.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'status', CASE WHEN v_approved THEN 1 ELSE 2 END
    ));
END;
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'agent_level_upsert(bigint, jsonb)',
        'agent_level_list(bigint)',
        'agent_upsert(bigint, jsonb)',
        'agent_list(bigint)',
        'agent_team_bind(bigint, jsonb)',
        'agent_team_list(bigint, bigint)',
        'agent_commission_apply(bigint, bigint)',
        'agent_commission_reverse(bigint, bigint)',
        'agent_withdraw_apply(bigint, jsonb)',
        'agent_withdraw_audit(bigint, jsonb)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
