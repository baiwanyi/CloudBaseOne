-- ============================================================================
-- 0001_tenant_auth：租户、员工身份、登录审计与用户偏好最终态
-- 归纳来源：0010_tenant_auth_domain、0011_tenant_auth_rpc
-- 约束：按文件名升序执行；租户归属表启用 FORCE RLS，RPC 为 SECURITY DEFINER 且仅授 service_role；
--       业务查询一律参数化，禁止 SQL 拼接，tenant_id 由云函数按登录会话推导。
-- ============================================================================

-- ============================================================================
-- 0010_tenant_auth_domain：租户与身份底座表（tenant / tenant_users / tenant_userlogin_log / tenant_usermeta）
--
-- 约定：
--   tenant                 租户目录（平台级，不设 tenant_id，不启用 RLS）；
--   tenant_users           员工与 CloudBase Auth UID 的映射，唯一 (tenant_id, cloudbase_uid)；
--   tenant_userlogin_log   登录审计流水，按 (tenant_id, ip) 与 (tenant_id, user_name) 建查询索引；
--   tenant_usermeta        用户级 JSONB 扩展元数据，唯一 (tenant_id, cloudbase_uid, meta_key)，
--                          仪表盘配置固定 meta_key='dashboard_widgets'，记录显示顺序与隐藏集合。
-- 安全：三张租户归属表启用 ENABLE + FORCE RLS，策略用 current_setting('app.current_tenant', true)::bigint；
--       RPC 为 SECURITY DEFINER + 固定 search_path，撤销 PUBLIC 仅授 service_role，校验 ACTIVE 租户用户归属；
--       不含任何用户明文敏感信息，mobile 仅存加密密文。
-- 幂等：全部 CREATE TABLE / INDEX / FUNCTION 可重复执行，策略重建使用 IF EXISTS 先删后建；元数据无种子数据。
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS cbos;

-- 租户主数据：id 为全局数值主键，与业务表 tenant_id bigint 对应
CREATE TABLE IF NOT EXISTS cbos.tenant (
    id          BIGINT PRIMARY KEY,
    code        TEXT NOT NULL,
    name        TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tenant_code UNIQUE (code),
    CONSTRAINT ck_tenant_status CHECK (status IN ('ACTIVE', 'DISABLED'))
);

-- 员工身份映射：CloudBase Auth UID 关联租户与唯一角色（3 角色固定字典）
CREATE TABLE IF NOT EXISTS cbos.tenant_users (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL REFERENCES cbos.tenant (id),
    cloudbase_uid   TEXT NOT NULL,
    user_name       TEXT NOT NULL DEFAULT '',
    mobile          TEXT NULL,
    role_code       TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tenant_user_uid UNIQUE (tenant_id, cloudbase_uid),
    CONSTRAINT ck_tenant_user_role CHECK (
        role_code IN ('platform_admin', 'tenant_owner', 'support')
    ),
    CONSTRAINT ck_tenant_user_status CHECK (status IN ('ACTIVE', 'DISABLED'))
);

CREATE INDEX IF NOT EXISTS idx_tenant_user_tenant ON cbos.tenant_users (tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_tenant_user_role ON cbos.tenant_users (tenant_id, role_code);

-- 登录流水：记录每次登录尝试的脱敏结果，失败原因仅存归一文案
CREATE TABLE IF NOT EXISTS cbos.tenant_userlogin_log (
    id                  BIGSERIAL PRIMARY KEY,
    tenant_id           BIGINT NOT NULL,
    user_name           TEXT NOT NULL DEFAULT '',
    openid              TEXT NULL,
    ip                  TEXT NULL,
    user_agent          TEXT NULL,
    device_fingerprint  TEXT NULL,
    login_type          TEXT NOT NULL,
    status              TEXT NOT NULL,
    failure_reason      TEXT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_login_log_type CHECK (login_type IN ('PASSWORD')),
    CONSTRAINT ck_login_log_status CHECK (status IN ('SUCCESS', 'FAILED'))
);

CREATE INDEX IF NOT EXISTS idx_login_log_tenant_ip ON cbos.tenant_userlogin_log (tenant_id, ip, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_log_tenant_user ON cbos.tenant_userlogin_log (tenant_id, user_name, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.tenant_usermeta (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL REFERENCES cbos.tenant (id),
    cloudbase_uid   TEXT NOT NULL,
    meta_key        TEXT NOT NULL,
    meta_value      JSONB NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_usermeta_scope UNIQUE (tenant_id, cloudbase_uid, meta_key)
);

CREATE INDEX IF NOT EXISTS idx_usermeta_tenant_user ON cbos.tenant_usermeta (tenant_id, cloudbase_uid);

-- 租户归属表统一启用强制 RLS，租户上下文由事务内 SET LOCAL app.current_tenant 注入
DO $$
DECLARE
    tbl text;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['tenant_users', 'tenant_userlogin_log', 'tenant_usermeta'] LOOP
        EXECUTE format('ALTER TABLE cbos.%I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON cbos.%I', tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON cbos.%I USING (tenant_id = current_setting(''app.current_tenant'', true)::bigint) '
            || 'WITH CHECK (tenant_id = current_setting(''app.current_tenant'', true)::bigint)',
            tbl
        );
    END LOOP;
END $$;

-- 用户级元数据读写 RPC：tenant_id 由云函数按会话推导，禁止客户端直传
CREATE OR REPLACE FUNCTION public.tenant_usermeta_get(
    p_tenant_id bigint,
    p_cloudbase_uid text,
    p_meta_key text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_value jsonb;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM cbos.tenant_users AS tu
        WHERE tu.tenant_id = p_tenant_id
          AND tu.cloudbase_uid = p_cloudbase_uid
          AND tu.status = 'ACTIVE'
    ) THEN
        RETURN NULL;
    END IF;

    SELECT um.meta_value INTO v_value
    FROM cbos.tenant_usermeta AS um
    WHERE um.tenant_id = p_tenant_id
      AND um.cloudbase_uid = p_cloudbase_uid
      AND um.meta_key = p_meta_key;

    RETURN v_value;
END;
$$;

CREATE OR REPLACE FUNCTION public.tenant_usermeta_save(
    p_tenant_id bigint,
    p_cloudbase_uid text,
    p_meta_key text,
    p_meta_value jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    IF p_meta_value IS NULL OR jsonb_typeof(p_meta_value) <> 'object' THEN
        RAISE EXCEPTION 'invalid meta_value';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM cbos.tenant_users AS tu
        WHERE tu.tenant_id = p_tenant_id
          AND tu.cloudbase_uid = p_cloudbase_uid
          AND tu.status = 'ACTIVE'
    ) THEN
        RAISE EXCEPTION 'tenant user not found';
    END IF;

    INSERT INTO cbos.tenant_usermeta (tenant_id, cloudbase_uid, meta_key, meta_value, updated_at)
    VALUES (p_tenant_id, p_cloudbase_uid, p_meta_key, p_meta_value, NOW())
    ON CONFLICT (tenant_id, cloudbase_uid, meta_key)
    DO UPDATE SET meta_value = EXCLUDED.meta_value, updated_at = NOW();

    RETURN jsonb_build_object('metaKey', p_meta_key, 'metaValue', p_meta_value);
END;
$$;

REVOKE ALL ON FUNCTION public.tenant_usermeta_get(bigint, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_usermeta_get(bigint, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.tenant_usermeta_save(bigint, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_usermeta_save(bigint, text, text, jsonb) TO service_role;

-- ============================================================================
-- 0011_tenant_auth_rpc：租户身份与员工/登录日志 RPC 最终态（与增量迁移 0050 同步）
--
-- 说明：
--   tenant_auth_resolve   Bearer 令牌核验后的 uid → tenant_users 身份（租户/角色，仅 ACTIVE）
--   tenant_user_list      租户员工分页检索（不含手机号明文）
--   tenant_user_upsert    员工预创建/更新（3 角色白名单校验）
--   tenant_user_disable   禁用员工（保护最后一个 ACTIVE platform_admin）
--   tenant_role_assign    原子更新员工角色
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
        'userName', tu.user_name
    )
    FROM cbos.tenant_users AS tu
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
        FROM cbos.tenant_users AS tu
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
    v_row cbos.tenant_users;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0
       OR COALESCE(p_cloudbase_uid, '') = ''
       OR p_role_code NOT IN ('platform_admin', 'tenant_owner', 'support') THEN
        RETURN NULL;
    END IF;
    INSERT INTO cbos.tenant_users (tenant_id, cloudbase_uid, user_name, mobile, role_code)
    VALUES (p_tenant_id, p_cloudbase_uid, COALESCE(p_user_name, ''), NULLIF(p_mobile, ''), p_role_code)
    ON CONFLICT (tenant_id, cloudbase_uid) DO UPDATE
        SET user_name = COALESCE(NULLIF(EXCLUDED.user_name, ''), tenant_users.user_name),
            mobile = COALESCE(EXCLUDED.mobile, tenant_users.mobile),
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
    v_row cbos.tenant_users;
BEGIN
    IF p_tenant_id IS NULL OR COALESCE(p_cloudbase_uid, '') = '' THEN
        RETURN NULL;
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.tenant_users AS tu
        WHERE tu.tenant_id = p_tenant_id
          AND tu.cloudbase_uid = p_cloudbase_uid
          AND tu.role_code = 'platform_admin'
          AND tu.status = 'ACTIVE'
          AND (
              SELECT count(*) FROM cbos.tenant_users AS other
              WHERE other.tenant_id = p_tenant_id AND other.role_code = 'platform_admin' AND other.status = 'ACTIVE'
          ) <= 1
    ) THEN
        RETURN NULL;
    END IF;
    UPDATE cbos.tenant_users AS tu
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
    p_role_code text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_user_id bigint;
BEGIN
    IF p_tenant_id IS NULL OR COALESCE(p_cloudbase_uid, '') = ''
       OR p_role_code NOT IN ('platform_admin', 'tenant_owner', 'support') THEN
        RETURN NULL;
    END IF;
    SELECT tu.id INTO v_user_id
    FROM cbos.tenant_users AS tu
    WHERE tu.tenant_id = p_tenant_id AND tu.cloudbase_uid = p_cloudbase_uid;
    IF v_user_id IS NULL THEN
        RETURN NULL;
    END IF;
    UPDATE cbos.tenant_users
    SET role_code = p_role_code, updated_at = NOW()
    WHERE id = v_user_id;
    RETURN jsonb_build_object(
        'tenantId', p_tenant_id,
        'uid', p_cloudbase_uid,
        'roleCode', p_role_code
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
       OR p_login_type NOT IN ('PASSWORD')
       OR p_status NOT IN ('SUCCESS', 'FAILED') THEN
        RETURN NULL;
    END IF;
    INSERT INTO cbos.tenant_userlogin_log (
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
        FROM cbos.tenant_userlogin_log AS l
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

REVOKE ALL ON FUNCTION public.tenant_role_assign(bigint, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_role_assign(bigint, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.tenant_login_log_insert(bigint, text, text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_login_log_insert(bigint, text, text, text, text, text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.tenant_login_log_list(bigint, text, text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_login_log_list(bigint, text, text, text, integer, integer) TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE cbos.tenant_users, cbos.tenant_userlogin_log, cbos.tenant_usermeta TO service_role;
GRANT USAGE, SELECT ON SEQUENCE cbos.tenant_user_id_seq, cbos.login_log_id_seq, cbos.tenant_usermeta_id_seq TO service_role;
