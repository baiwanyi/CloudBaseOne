-- ============================================================================
-- 0093_subscribe_consent：小程序订阅消息授权三态留痕与模板白名单
-- 约定：仅回传 accept/reject/ban 三态，ban 不再提示且不重试；模板 ID 由服务端配置下发。
-- 安全：表启用 ENABLE + FORCE RLS，函数 SECURITY DEFINER 且仅授 service_role，不回显手机号与 openid。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，唯一键 (tenant_id, customer_id, template_id)。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.mini_subscribe_consent (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    customer_id BIGINT NOT NULL REFERENCES cbos.customer (id) ON DELETE CASCADE,
    template_id TEXT NOT NULL,
    status      TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_mini_subscribe_consent UNIQUE (tenant_id, customer_id, template_id),
    CONSTRAINT ck_mini_subscribe_status CHECK (status IN ('accept', 'reject', 'ban')),
    CONSTRAINT ck_mini_subscribe_template CHECK (template_id ~ '^[A-Za-z0-9_-]{1,128}$')
);
CREATE INDEX IF NOT EXISTS idx_mini_subscribe_customer ON cbos.mini_subscribe_consent (tenant_id, customer_id, updated_at DESC);

ALTER TABLE cbos.mini_subscribe_consent ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.mini_subscribe_consent FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'cbos' AND tablename = 'mini_subscribe_consent' AND policyname = 'tenant_isolation'
    ) THEN
        CREATE POLICY tenant_isolation ON cbos.mini_subscribe_consent
            USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
            WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.mini_subscribe_consent_upsert(
    p_tenant_id bigint,
    p_customer_id bigint,
    p_template_id text,
    p_status text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_id bigint;
BEGIN
    IF p_tenant_id <= 0 OR p_customer_id <= 0 OR p_template_id IS NULL
       OR p_status IS NULL OR p_status NOT IN ('accept', 'reject', 'ban') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订阅授权参数不合法');
    END IF;
    INSERT INTO cbos.mini_subscribe_consent (tenant_id, customer_id, template_id, status)
    VALUES (p_tenant_id, p_customer_id, p_template_id, p_status)
    ON CONFLICT (tenant_id, customer_id, template_id) DO UPDATE
        SET status = EXCLUDED.status, updated_at = NOW()
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'status', p_status));
END;
$$;

CREATE OR REPLACE FUNCTION public.mini_subscribe_templates(
    p_tenant_id bigint
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = cbos, public
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'templateKey', t.template_key,
        'providerTemplateId', t.provider_template_id,
        'title', t.title
    ) ORDER BY t.template_key), '[]'::jsonb)
    FROM cbos.notify_template_config AS t
    WHERE t.tenant_id = p_tenant_id AND t.enabled = TRUE AND t.channel = 'SUBSCRIBE'
      AND t.provider_template_id IS NOT NULL AND t.provider_template_id <> '';
$$;

REVOKE ALL ON FUNCTION public.mini_subscribe_consent_upsert(bigint, bigint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mini_subscribe_templates(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mini_subscribe_consent_upsert(bigint, bigint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mini_subscribe_templates(bigint) TO service_role;
