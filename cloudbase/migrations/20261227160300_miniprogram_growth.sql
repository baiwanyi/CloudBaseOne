-- ============================================================================
-- 0087_miniprogram_growth：小程序周期三接龙、代理商入网与评价创建
-- 约定：代理商以 openid 业务身份入网，不写 tenant_user；身份证与收款账户仅加密存储且不回显。
-- 安全：新增表启用 ENABLE + FORCE RLS，全部函数 SECURITY DEFINER 且仅授 service_role。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，唯一键防重复入网与重复追评。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.agent_openid (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    openid     TEXT NOT NULL,
    agent_id   BIGINT NOT NULL REFERENCES cbos.agent (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_agent_openid UNIQUE (tenant_id, openid)
);
CREATE INDEX IF NOT EXISTS idx_agent_openid_agent ON cbos.agent_openid (tenant_id, agent_id);

CREATE TABLE IF NOT EXISTS cbos.agent_onboarding (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    agent_id   BIGINT NOT NULL REFERENCES cbos.agent (id) ON DELETE CASCADE,
    step       TEXT NOT NULL DEFAULT 'IDENTITY',
    status     TEXT NOT NULL DEFAULT 'ACTIVE',
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_agent_onboarding UNIQUE (tenant_id, agent_id),
    CONSTRAINT ck_agent_onboarding_step CHECK (step IN ('IDENTITY', 'CONTRACT', 'PAYOUT', 'GUIDE', 'DONE')),
    CONSTRAINT ck_agent_onboarding_status CHECK (status IN ('ACTIVE', 'EXPIRED', 'CLOSED'))
);

CREATE OR REPLACE FUNCTION public.mall_customer_collection_records(
    p_tenant_id bigint,
    p_customer_id bigint
) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = cbos, public
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', p.id, 'activityId', p.activity_id, 'activityTitle', a.title,
        'amountCents', p.amount_cents, 'status', p.status, 'createdAt', p.created_at
    ) ORDER BY p.created_at DESC, p.id DESC), '[]'::jsonb)
    FROM cbos.collection_participant AS p
    JOIN cbos.collection_activity AS a ON a.id = p.activity_id AND a.tenant_id = p.tenant_id
    WHERE p.tenant_id = p_tenant_id AND p.customer_id = p_customer_id;
$$;

CREATE OR REPLACE FUNCTION public.mall_customer_agent_apply(
    p_tenant_id bigint,
    p_openid text,
    p_name text,
    p_phone text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_agent_id bigint;
    v_agent_no text;
    v_existing bigint;
BEGIN
    IF p_tenant_id <= 0 OR p_openid IS NULL OR length(p_openid) = 0 OR btrim(COALESCE(p_name, '')) = '' THEN
        RAISE EXCEPTION 'INVALID_PARAMS';
    END IF;
    SELECT agent_id INTO v_existing FROM cbos.agent_openid
    WHERE tenant_id = p_tenant_id AND openid = p_openid;
    IF v_existing IS NOT NULL THEN
        RETURN jsonb_build_object('agentId', v_existing, 'isExisting', true);
    END IF;
    v_agent_no := 'AG' || substr(encode(digest(p_tenant_id::text || ':' || p_openid, 'sha256'), 'hex'), 1, 16);
    INSERT INTO cbos.agent (tenant_id, agent_no, name, phone, status)
    VALUES (p_tenant_id, v_agent_no, btrim(p_name), NULLIF(btrim(COALESCE(p_phone, '')), ''), 1)
    RETURNING id INTO v_agent_id;
    INSERT INTO cbos.agent_openid (tenant_id, openid, agent_id)
    VALUES (p_tenant_id, p_openid, v_agent_id);
    INSERT INTO cbos.agent_onboarding (tenant_id, agent_id, step, status, expires_at)
    VALUES (p_tenant_id, v_agent_id, 'IDENTITY', 'ACTIVE', NOW() + INTERVAL '7 days');
    RETURN jsonb_build_object('agentId', v_agent_id, 'agentNo', v_agent_no, 'isExisting', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.mall_customer_agent_dashboard(
    p_tenant_id bigint,
    p_openid text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_agent_id bigint;
    v_result jsonb;
BEGIN
    SELECT agent_id INTO v_agent_id FROM cbos.agent_openid
    WHERE tenant_id = p_tenant_id AND openid = p_openid;
    IF v_agent_id IS NULL THEN RETURN NULL; END IF;
    SELECT jsonb_build_object(
        'agent', jsonb_build_object('id', a.id, 'agentNo', a.agent_no, 'name', a.name, 'status', a.status),
        'onboarding', jsonb_build_object(
            'step', o.step,
            'status', CASE WHEN o.status = 'ACTIVE' AND o.expires_at <= NOW() THEN 'EXPIRED' ELSE o.status END,
            'expiresAt', o.expires_at
        ),
        'commissionTotalCents', COALESCE((
            SELECT SUM(c.commission_cents) FROM cbos.agent_commission AS c
            WHERE c.tenant_id = a.tenant_id AND c.agent_id = a.id
        ), 0),
        'withdrawals', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('id', w.id, 'amountCents', w.amount_cents, 'status', w.status))
            FROM cbos.agent_withdraw AS w
            WHERE w.tenant_id = a.tenant_id AND w.agent_id = a.id
        ), '[]'::jsonb)
    ) INTO v_result
    FROM cbos.agent AS a
    LEFT JOIN cbos.agent_onboarding AS o ON o.tenant_id = a.tenant_id AND o.agent_id = a.id
    WHERE a.tenant_id = p_tenant_id AND a.id = v_agent_id;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.mall_customer_review_create(
    p_tenant_id bigint,
    p_customer_id bigint,
    p_order_id bigint,
    p_spu_id bigint,
    p_sku_id bigint,
    p_rating smallint,
    p_content text,
    p_moderation_level text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_review_id bigint;
BEGIN
    IF p_tenant_id <= 0 OR p_customer_id <= 0 OR p_rating NOT BETWEEN 1 AND 5
       OR btrim(COALESCE(p_content, '')) = '' OR char_length(btrim(p_content)) > 1000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '评价参数不合法');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.orders
        WHERE tenant_id = p_tenant_id AND id = p_order_id AND customer_id = p_customer_id AND status = 4
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ORDER_NOT_COMPLETED', 'message', '仅已完成订单可评价');
    END IF;
    INSERT INTO cbos.product_review (tenant_id, customer_id, order_id, spu_id, sku_id, rating, content, status)
    VALUES (
        p_tenant_id, p_customer_id, p_order_id, p_spu_id, p_sku_id, p_rating, btrim(p_content),
        CASE WHEN p_moderation_level = 'BLOCK' THEN 2 ELSE 0 END
    )
    ON CONFLICT (tenant_id, order_id, spu_id, sku_id) DO NOTHING
    RETURNING id INTO v_review_id;
    IF v_review_id IS NULL THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', true));
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_review_id, 'isIdempotent', false));
END;
$$;

CREATE OR REPLACE FUNCTION public.mall_customer_review_follow_up(
    p_tenant_id bigint,
    p_customer_id bigint,
    p_review_id bigint,
    p_content text,
    p_moderation_level text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_created_at timestamptz;
    v_status smallint;
    v_updated_id bigint;
BEGIN
    SELECT created_at, status INTO v_created_at, v_status FROM cbos.product_review
    WHERE tenant_id = p_tenant_id AND id = p_review_id AND customer_id = p_customer_id;
    IF NOT FOUND OR v_status <> 1 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REVIEW_NOT_FOUND', 'message', '评价不存在或未通过审核');
    END IF;
    IF v_created_at + INTERVAL '7 days' > NOW() THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FOLLOW_UP_TOO_EARLY', 'message', '确认收货七天后可追评一次');
    END IF;
    UPDATE cbos.product_review
    SET content = content || E'\n【追评】' || btrim(p_content),
        status = CASE WHEN p_moderation_level = 'BLOCK' THEN 2 ELSE status END,
        updated_at = NOW()
    WHERE tenant_id = p_tenant_id AND id = p_review_id
      AND NOT EXISTS (
          SELECT 1 FROM cbos.product_review
          WHERE tenant_id = p_tenant_id AND id = p_review_id AND content LIKE '%【追评】%'
      )
    RETURNING id INTO v_updated_id;
    IF v_updated_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FOLLOW_UP_EXISTS', 'message', '该评价已追评');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_updated_id));
END;
$$;

ALTER TABLE cbos.agent_openid ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.agent_openid FORCE ROW LEVEL SECURITY;
ALTER TABLE cbos.agent_onboarding ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.agent_onboarding FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'cbos' AND tablename = 'agent_openid' AND policyname = 'tenant_isolation'
    ) THEN
        CREATE POLICY tenant_isolation ON cbos.agent_openid
            USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
            WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'cbos' AND tablename = 'agent_onboarding' AND policyname = 'tenant_isolation'
    ) THEN
        CREATE POLICY tenant_isolation ON cbos.agent_onboarding
            USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
            WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.mall_customer_collection_records(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mall_customer_agent_apply(bigint, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mall_customer_agent_dashboard(bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mall_customer_review_create(bigint, bigint, bigint, bigint, bigint, smallint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mall_customer_review_follow_up(bigint, bigint, bigint, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mall_customer_collection_records(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.mall_customer_agent_apply(bigint, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mall_customer_agent_dashboard(bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mall_customer_review_create(bigint, bigint, bigint, bigint, bigint, smallint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mall_customer_review_follow_up(bigint, bigint, bigint, text, text) TO service_role;
