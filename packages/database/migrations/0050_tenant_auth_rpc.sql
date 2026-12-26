-- 0050_tenant_auth_rpc：租户身份与员工/登录日志 RPC（与 schema/0011 同步）
-- 幂等：CREATE OR REPLACE + 幂等 GRANT；安全：SECURITY DEFINER，仅授 service_role。

-- ============================================================================
-- 0011_tenant_auth_rpc：租户身份与员工/登录日志 RPC 最终态（与增量迁移 0050 同步）
--
-- 说明：
--   tenant_auth_resolve   Bearer 令牌核验后的 uid → tenant_user 身份（租户/角色/门店，仅 ACTIVE）
--   tenant_user_list      租户员工分页检索（不含手机号明文）
--   tenant_user_upsert    员工预创建/更新（6 角色白名单校验）
--   tenant_user_disable   禁用员工（保护最后一个 ACTIVE platform_admin）
--   tenant_role_assign    原子更新员工角色并重建门店授权
--   tenant_login_log_insert / tenant_login_log_list  登录审计流水写入与分页查询
-- 安全：SECURITY DEFINER + 固定 search_path，撤销 PUBLIC，仅授 service_role；
--       p_tenant_id 必须由云函数按会话推导传入，禁止客户端直传；函数内显式按 tenant_id 过滤。
-- 幂等：CREATE OR REPLACE 可重复执行；表权限与序列授权幂等。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.tenant_auth_resolve(p_cloudbase_uid text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'tenantId', tu.tenant_id,
        'roleCode', tu.role_code,
        'status', tu.status,
        'userName', tu.user_name,
        'storeIds', COALESCE((
            SELECT jsonb_agg(su.store_id ORDER BY su.store_id)
            FROM cbos.store_user AS su
            WHERE su.tenant_id = tu.tenant_id AND su.user_id = tu.id
        ), '[]'::jsonb)
    )
    FROM cbos.tenant_user AS tu
    WHERE tu.cloudbase_uid = p_cloudbase_uid
      AND tu.status = 'ACTIVE'
    ORDER BY tu.id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.tenant_user_list(
    p_tenant_id bigint,
    p_keyword text,
    p_limit int,
    p_offset int
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH filtered AS (
        SELECT tu.id, tu.cloudbase_uid, tu.user_name, tu.role_code, tu.status, tu.created_at, tu.updated_at
        FROM cbos.tenant_user AS tu
        WHERE tu.tenant_id = p_tenant_id
          AND (
              COALESCE(p_keyword, '') = ''
              OR strpos(lower(tu.user_name), lower(p_keyword)) > 0
              OR strpos(lower(tu.cloudbase_uid), lower(p_keyword)) > 0
          )
    ), paged AS (
        SELECT * FROM filtered
        ORDER BY created_at DESC, id DESC
        LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 100))
        OFFSET GREATEST(0, COALESCE(p_offset, 0))
    )
    SELECT jsonb_build_object(
        'total', (SELECT count(*) FROM filtered),
        'list', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', id,
                'uid', cloudbase_uid,
                'userName', user_name,
                'roleCode', role_code,
                'status', status,
                'createdAt', FLOOR(EXTRACT(EPOCH FROM created_at) * 1000),
                'updatedAt', FLOOR(EXTRACT(EPOCH FROM updated_at) * 1000)
            ))
            FROM paged
        ), '[]'::jsonb)
    )
$$;

CREATE OR REPLACE FUNCTION public.tenant_user_upsert(
    p_tenant_id bigint,
    p_cloudbase_uid text,
    p_user_name text,
    p_mobile text,
    p_role_code text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_row cbos.tenant_user;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0
       OR COALESCE(p_cloudbase_uid, '') = ''
       OR p_role_code NOT IN ('platform_admin', 'tenant_owner', 'store_manager', 'cashier', 'finance', 'support') THEN
        RETURN NULL;
    END IF;
    INSERT INTO cbos.tenant_user (tenant_id, cloudbase_uid, user_name, mobile, role_code)
    VALUES (p_tenant_id, p_cloudbase_uid, COALESCE(p_user_name, ''), NULLIF(p_mobile, ''), p_role_code)
    ON CONFLICT (tenant_id, cloudbase_uid) DO UPDATE
        SET user_name = COALESCE(NULLIF(EXCLUDED.user_name, ''), tenant_user.user_name),
            mobile = COALESCE(EXCLUDED.mobile, tenant_user.mobile),
            role_code = EXCLUDED.role_code,
            updated_at = NOW()
    RETURNING * INTO v_row;
    RETURN jsonb_build_object(
        'id', v_row.id,
        'tenantId', v_row.tenant_id,
        'uid', v_row.cloudbase_uid,
        'userName', v_row.user_name,
        'roleCode', v_row.role_code,
        'status', v_row.status,
        'createdAt', FLOOR(EXTRACT(EPOCH FROM v_row.created_at) * 1000),
        'updatedAt', FLOOR(EXTRACT(EPOCH FROM v_row.updated_at) * 1000)
    );
END
$$;

CREATE OR REPLACE FUNCTION public.tenant_user_disable(
    p_tenant_id bigint,
    p_cloudbase_uid text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_row cbos.tenant_user;
BEGIN
    IF p_tenant_id IS NULL OR COALESCE(p_cloudbase_uid, '') = '' THEN
        RETURN NULL;
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.tenant_user AS tu
        WHERE tu.tenant_id = p_tenant_id
          AND tu.cloudbase_uid = p_cloudbase_uid
          AND tu.role_code = 'platform_admin'
          AND tu.status = 'ACTIVE'
          AND (
              SELECT count(*) FROM cbos.tenant_user AS other
              WHERE other.tenant_id = p_tenant_id AND other.role_code = 'platform_admin' AND other.status = 'ACTIVE'
          ) <= 1
    ) THEN
        RETURN NULL;
    END IF;
    UPDATE cbos.tenant_user AS tu
    SET status = 'DISABLED', updated_at = NOW()
    WHERE tu.tenant_id = p_tenant_id AND tu.cloudbase_uid = p_cloudbase_uid
    RETURNING * INTO v_row;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    RETURN jsonb_build_object(
        'tenantId', v_row.tenant_id,
        'uid', v_row.cloudbase_uid,
        'status', v_row.status,
        'updatedAt', FLOOR(EXTRACT(EPOCH FROM v_row.updated_at) * 1000)
    );
END
$$;

CREATE OR REPLACE FUNCTION public.tenant_role_assign(
    p_tenant_id bigint,
    p_cloudbase_uid text,
    p_role_code text,
    p_store_ids bigint[]
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_user_id bigint;
    v_stores bigint[] := COALESCE(p_store_ids, ARRAY[]::bigint[]);
BEGIN
    IF p_tenant_id IS NULL OR COALESCE(p_cloudbase_uid, '') = ''
       OR p_role_code NOT IN ('platform_admin', 'tenant_owner', 'store_manager', 'cashier', 'finance', 'support') THEN
        RETURN NULL;
    END IF;
    SELECT tu.id INTO v_user_id
    FROM cbos.tenant_user AS tu
    WHERE tu.tenant_id = p_tenant_id AND tu.cloudbase_uid = p_cloudbase_uid;
    IF v_user_id IS NULL THEN
        RETURN NULL;
    END IF;
    UPDATE cbos.tenant_user
    SET role_code = p_role_code, updated_at = NOW()
    WHERE id = v_user_id;
    DELETE FROM cbos.store_user AS su
    WHERE su.tenant_id = p_tenant_id
      AND su.user_id = v_user_id
      AND NOT (su.store_id = ANY (v_stores));
    INSERT INTO cbos.store_user (tenant_id, store_id, user_id, role_code)
    SELECT p_tenant_id, s.store_id, v_user_id, p_role_code
    FROM unnest(v_stores) AS s(store_id)
    ON CONFLICT (tenant_id, store_id, user_id) DO UPDATE
        SET role_code = EXCLUDED.role_code, updated_at = NOW();
    RETURN jsonb_build_object(
        'tenantId', p_tenant_id,
        'uid', p_cloudbase_uid,
        'roleCode', p_role_code,
        'storeIds', to_jsonb(v_stores)
    );
END
$$;

CREATE OR REPLACE FUNCTION public.tenant_login_log_insert(
    p_tenant_id bigint,
    p_user_name text,
    p_openid text,
    p_ip text,
    p_user_agent text,
    p_device_fingerprint text,
    p_login_type text,
    p_status text,
    p_failure_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id bigint;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0
       OR p_login_type NOT IN ('PASSWORD', 'WECHAT')
       OR p_status NOT IN ('SUCCESS', 'FAILED') THEN
        RETURN NULL;
    END IF;
    INSERT INTO cbos.login_log (
        tenant_id, user_name, openid, ip, user_agent, device_fingerprint, login_type, status, failure_reason
    ) VALUES (
        p_tenant_id, COALESCE(p_user_name, ''), NULLIF(p_openid, ''), NULLIF(p_ip, ''),
        NULLIF(p_user_agent, ''), NULLIF(p_device_fingerprint, ''), p_login_type, p_status,
        NULLIF(p_failure_reason, '')
    ) RETURNING id INTO v_id;
    RETURN jsonb_build_object('id', v_id);
END
$$;

CREATE OR REPLACE FUNCTION public.tenant_login_log_list(
    p_tenant_id bigint,
    p_keyword text,
    p_status text,
    p_login_type text,
    p_limit int,
    p_offset int
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH filtered AS (
        SELECT l.id, l.user_name, l.ip, l.login_type, l.status, l.failure_reason, l.created_at
        FROM cbos.login_log AS l
        WHERE l.tenant_id = p_tenant_id
          AND (COALESCE(p_status, '') = '' OR l.status = p_status)
          AND (COALESCE(p_login_type, '') = '' OR l.login_type = p_login_type)
          AND (
              COALESCE(p_keyword, '') = ''
              OR strpos(lower(l.user_name), lower(p_keyword)) > 0
              OR strpos(COALESCE(l.ip, ''), p_keyword) > 0
          )
    ), paged AS (
        SELECT * FROM filtered
        ORDER BY created_at DESC, id DESC
        LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 100))
        OFFSET GREATEST(0, COALESCE(p_offset, 0))
    )
    SELECT jsonb_build_object(
        'total', (SELECT count(*) FROM filtered),
        'list', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', id,
                'userName', user_name,
                'ip', ip,
                'loginType', login_type,
                'status', status,
                'failureReason', failure_reason,
                'createdAt', FLOOR(EXTRACT(EPOCH FROM created_at) * 1000)
            ))
            FROM paged
        ), '[]'::jsonb)
    )
$$;

REVOKE ALL ON FUNCTION public.tenant_auth_resolve(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_auth_resolve(text) TO service_role;

REVOKE ALL ON FUNCTION public.tenant_user_list(bigint, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_user_list(bigint, text, integer, integer) TO service_role;

REVOKE ALL ON FUNCTION public.tenant_user_upsert(bigint, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_user_upsert(bigint, text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.tenant_user_disable(bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_user_disable(bigint, text) TO service_role;

REVOKE ALL ON FUNCTION public.tenant_role_assign(bigint, text, text, bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_role_assign(bigint, text, text, bigint[]) TO service_role;

REVOKE ALL ON FUNCTION public.tenant_login_log_insert(bigint, text, text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_login_log_insert(bigint, text, text, text, text, text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.tenant_login_log_list(bigint, text, text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_login_log_list(bigint, text, text, text, integer, integer) TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE cbos.tenant_user, cbos.store_user, cbos.login_log TO service_role;
GRANT USAGE, SELECT ON SEQUENCE cbos.tenant_user_id_seq, cbos.store_user_id_seq, cbos.login_log_id_seq TO service_role;
