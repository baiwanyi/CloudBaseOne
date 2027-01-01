-- ============================================================================
-- 0005_api_key：API Key 管理最终态
-- 归纳来源：0015_api_key
-- 约束：按文件名升序执行；租户归属表启用 FORCE RLS，RPC 为 SECURITY DEFINER 且仅授 service_role；
--       业务查询一律参数化，禁止 SQL 拼接，tenant_id 由云函数按登录会话推导。
-- ============================================================================

-- ============================================================================
-- 0015_api_key：应用凭证表与签发/查询/吊销/校验 RPC
-- 约定：按 (tenant_id, app_key) 唯一；仅保存 SHA-256 摘要，不保存应用密钥明文。
-- 安全：启用 ENABLE + FORCE RLS；RPC 以 SECURITY DEFINER + 固定 search_path 执行；
--       撤销 PUBLIC 仅授 service_role；校验时强制 status=1 且未过期。
-- 幂等：CREATE TABLE / POLICY 与 CREATE OR REPLACE FUNCTION 可重复执行。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.api_key (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    app_key      TEXT NOT NULL,
    app_name     TEXT NOT NULL,
    secret_hash  TEXT NOT NULL,
    scopes       JSONB NOT NULL DEFAULT '[]'::jsonb,
    status       SMALLINT NOT NULL DEFAULT 1,
    expires_at   TIMESTAMPTZ NULL,
    last_used_at TIMESTAMPTZ NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_api_key UNIQUE (tenant_id, app_key),
    CONSTRAINT ck_api_key_app_key CHECK (app_key ~ '^ak_[a-f0-9]{32}$'),
    CONSTRAINT ck_api_key_name CHECK (app_name <> '' AND char_length(app_name) <= 64),
    CONSTRAINT ck_api_key_secret CHECK (secret_hash ~ '^[a-f0-9]{64}$'),
    CONSTRAINT ck_api_key_status CHECK (status IN (0, 1)),
    CONSTRAINT ck_api_key_scopes CHECK (jsonb_typeof(scopes) = 'array')
);

ALTER TABLE cbos.api_key ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.api_key FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos.api_key;
CREATE POLICY tenant_isolation ON cbos.api_key
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

CREATE OR REPLACE FUNCTION public.api_key_create(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_app_key text := LEFT(btrim(COALESCE(v_payload->>'appKey', '')), 36);
    v_app_name text := LEFT(btrim(COALESCE(v_payload->>'appName', '')), 64);
    v_secret_hash text := LEFT(btrim(COALESCE(v_payload->>'secretHash', '')), 64);
    v_scopes jsonb := COALESCE(v_payload->'scopes', '[]'::jsonb);
    v_expires_at timestamptz := NULLIF(v_payload->>'expiresAt', '')::timestamptz;
    v_row cbos.api_key%ROWTYPE;
BEGIN
    IF v_app_key !~ '^ak_[a-f0-9]{32}$' OR v_app_name = '' OR v_secret_hash !~ '^[a-f0-9]{64}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '应用凭证参数不合法');
    END IF;
    IF jsonb_typeof(v_scopes) <> 'array' OR jsonb_array_length(v_scopes) > 20 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '应用权限范围不合法');
    END IF;
    IF EXISTS (SELECT 1 FROM cbos.api_key AS k WHERE k.tenant_id = p_tenant_id AND k.app_key = v_app_key) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '应用凭证已存在');
    END IF;
    INSERT INTO cbos.api_key (tenant_id, app_key, app_name, secret_hash, scopes, expires_at)
    VALUES (p_tenant_id, v_app_key, v_app_name, v_secret_hash, v_scopes, v_expires_at)
    RETURNING * INTO v_row;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'appKey', v_row.app_key, 'appName', v_row.app_name, 'scopes', v_row.scopes,
        'status', v_row.status, 'expiresAt', v_row.expires_at
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.api_key_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'appKey', k.app_key, 'appName', k.app_name, 'scopes', k.scopes,
        'status', k.status, 'expiresAt', k.expires_at, 'lastUsedAt', k.last_used_at,
        'createdAt', k.created_at
    ) ORDER BY k.created_at DESC, k.id DESC), '[]'::jsonb)
    FROM cbos.api_key AS k
    WHERE k.tenant_id = p_tenant_id;
$$;

CREATE OR REPLACE FUNCTION public.api_key_revoke(p_tenant_id bigint, p_app_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_updated integer;
BEGIN
    UPDATE cbos.api_key SET status = 0, updated_at = NOW()
    WHERE tenant_id = p_tenant_id AND app_key = p_app_key;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated = 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '应用凭证不存在');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('appKey', p_app_key, 'status', 0));
END;
$$;

CREATE OR REPLACE FUNCTION public.api_key_resolve(p_tenant_id bigint, p_app_key text, p_secret_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_row cbos.api_key%ROWTYPE;
BEGIN
    SELECT * INTO v_row
    FROM cbos.api_key AS k
    WHERE k.tenant_id = p_tenant_id AND k.app_key = p_app_key
    LIMIT 1;
    IF NOT FOUND OR v_row.status <> 1
       OR (p_secret_hash IS NOT NULL AND v_row.secret_hash <> p_secret_hash)
       OR (v_row.expires_at IS NOT NULL AND v_row.expires_at <= NOW()) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_KEY', 'message', '应用凭证无效或已过期');
    END IF;
    UPDATE cbos.api_key SET last_used_at = NOW() WHERE id = v_row.id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'appKey', v_row.app_key, 'appName', v_row.app_name, 'scopes', v_row.scopes,
        'expiresAt', v_row.expires_at
    ));
END;
$$;

REVOKE ALL ON FUNCTION public.api_key_create (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.api_key_list (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.api_key_revoke (bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.api_key_resolve (bigint, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.api_key_create (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_key_list (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_key_revoke (bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.api_key_resolve (bigint, text, text) TO service_role;
