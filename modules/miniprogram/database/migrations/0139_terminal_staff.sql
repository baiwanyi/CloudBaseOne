-- ============================================================================
-- 0088_terminal_staff：小程序店员 openid 与 tenant_user 绑定及解析
-- 约定：代理商 openid 走 agent_openid，店员 openid 走本表，二者与顾客 customer 身份严格隔离。
-- 安全：表启用 ENABLE + FORCE RLS，函数 SECURITY DEFINER 且仅授 service_role，不回显 openid 与手机号。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，RLS 策略按存在性条件创建。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.terminal_staff_openid (
    id             BIGSERIAL PRIMARY KEY,
    tenant_id      BIGINT NOT NULL,
    openid         TEXT NOT NULL,
    tenant_user_id BIGINT NOT NULL REFERENCES cbos.tenant_user (id) ON DELETE CASCADE,
    bound_by       TEXT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_terminal_staff_openid UNIQUE (tenant_id, openid),
    CONSTRAINT ck_terminal_staff_openid CHECK (openid <> '')
);
CREATE INDEX IF NOT EXISTS idx_terminal_staff_user ON cbos.terminal_staff_openid (tenant_id, tenant_user_id);

ALTER TABLE cbos.terminal_staff_openid ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.terminal_staff_openid FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'cbos' AND tablename = 'terminal_staff_openid' AND policyname = 'tenant_isolation'
    ) THEN
        CREATE POLICY tenant_isolation ON cbos.terminal_staff_openid
            USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
            WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.terminal_staff_bind(
    p_tenant_id bigint,
    p_openid text,
    p_tenant_user_id bigint,
    p_bound_by text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_id bigint;
BEGIN
    IF p_tenant_id <= 0 OR p_openid IS NULL OR length(p_openid) = 0 OR p_tenant_user_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '店员绑定参数不合法');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.tenant_user
        WHERE tenant_id = p_tenant_id AND id = p_tenant_user_id AND status = 'ACTIVE'
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '店员账号不存在或已停用');
    END IF;
    INSERT INTO cbos.terminal_staff_openid (tenant_id, openid, tenant_user_id, bound_by)
    VALUES (p_tenant_id, p_openid, p_tenant_user_id, NULLIF(btrim(COALESCE(p_bound_by, '')), ''))
    ON CONFLICT (tenant_id, openid) DO UPDATE
        SET tenant_user_id = EXCLUDED.tenant_user_id, bound_by = EXCLUDED.bound_by
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.terminal_staff_resolve(
    p_tenant_id bigint,
    p_openid text
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = cbos, public
AS $$
    SELECT CASE WHEN u.status = 'ACTIVE' THEN jsonb_build_object(
        'uid', u.cloudbase_uid,
        'tenantUserId', u.id,
        'tenantId', u.tenant_id,
        'userName', u.user_name,
        'roleCode', u.role_code,
        'status', u.status
    ) ELSE NULL END
    FROM cbos.terminal_staff_openid AS b
    JOIN cbos.tenant_user AS u ON u.id = b.tenant_user_id AND u.tenant_id = b.tenant_id
    WHERE b.tenant_id = p_tenant_id AND b.openid = p_openid
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.terminal_staff_bind(bigint, text, bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.terminal_staff_resolve(bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.terminal_staff_bind(bigint, text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.terminal_staff_resolve(bigint, text) TO service_role;
