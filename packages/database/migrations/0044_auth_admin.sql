-- ============================================================================
-- 0044_auth_admin：用户与角色管理权限种子及管理面 RPC
--
-- 说明：新增细粒度用户/角色/权限字典权限码并授予 admin 角色；提供管理面用户与角色的参数化 RPC。
-- 安全：全部函数撤销 PUBLIC 执行权限，仅授予 service_role；函数内表名限定 cbos，入参全部走占位符；
--       保护内置角色 admin/user 与最后一个管理员，角色权限仅接受权限字典中已存在的 key。
-- 幂等：INSERT ON CONFLICT DO NOTHING、UPDATE 判重与 CREATE OR REPLACE，可重复执行。
-- ============================================================================

INSERT INTO cbos.permissions (key, name, module) VALUES
    ('user:read', '查看用户', 'auth'),
    ('user:update', '编辑用户资料', 'auth'),
    ('user:delete', '删除用户', 'auth'),
    ('role:read', '查看角色', 'auth'),
    ('role:create', '创建角色', 'auth'),
    ('role:update', '编辑角色权限', 'auth'),
    ('role:delete', '删除角色', 'auth'),
    ('permission:read', '查看权限字典', 'auth')
ON CONFLICT (key) DO NOTHING;

UPDATE cbos.roles
SET permissions = permissions || '["user:read","user:update","user:delete","role:read","role:create","role:update","role:delete","permission:read"]'::jsonb,
    updated_at = NOW()
WHERE key = 'admin'
  AND NOT (permissions ? 'user:read');

-- 用户分页列表：关键词匹配昵称、邮箱与手机号，使用 strpos 避免 LIKE 通配符注入
CREATE OR REPLACE FUNCTION public.auth_admin_user_list(p_keyword text, p_limit int, p_offset int)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH filtered AS (
        SELECT u.uid, u.email, u.nickname, u.avatar, u.phone, u.role_key, u.created_at, u.updated_at
        FROM cbos.users AS u
        WHERE COALESCE(p_keyword, '') = ''
           OR strpos(lower(u.nickname), lower(p_keyword)) > 0
           OR strpos(lower(u.email), lower(p_keyword)) > 0
           OR strpos(lower(u.phone), lower(p_keyword)) > 0
           OR strpos(lower(u.uid), lower(p_keyword)) > 0
    )
    SELECT jsonb_build_object(
        'total', (SELECT count(*) FROM filtered),
        'list', COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'uid', f.uid,
                        'email', f.email,
                        'nickname', f.nickname,
                        'avatar', f.avatar,
                        'phone', f.phone,
                        'role', f.role_key,
                        'createdAt', floor(extract(epoch FROM f.created_at) * 1000)::bigint,
                        'updatedAt', floor(extract(epoch FROM f.updated_at) * 1000)::bigint
                    )
                    ORDER BY f.created_at DESC, f.uid ASC
                )
                FROM (
                    SELECT * FROM filtered
                    ORDER BY created_at DESC, uid ASC
                    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 100))
                    OFFSET GREATEST(0, COALESCE(p_offset, 0))
                ) AS f
            ),
            '[]'::jsonb
        )
    )
$$;

-- 用户资料更新：仅更新传入的非 NULL 白名单字段，不触碰角色与密码变更时间
CREATE OR REPLACE FUNCTION public.auth_admin_user_update(
    p_uid text,
    p_email text,
    p_nickname text,
    p_avatar text,
    p_phone text
)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH updated AS (
        UPDATE cbos.users AS u
        SET email = COALESCE(p_email, u.email),
            nickname = COALESCE(p_nickname, u.nickname),
            avatar = COALESCE(p_avatar, u.avatar),
            phone = COALESCE(p_phone, u.phone),
            updated_at = NOW()
        WHERE u.uid = p_uid
        RETURNING u.uid, u.email, u.nickname, u.avatar, u.phone, u.role_key, u.created_at, u.updated_at
    )
    SELECT jsonb_build_object(
        'uid', updated.uid,
        'email', updated.email,
        'nickname', updated.nickname,
        'avatar', updated.avatar,
        'phone', updated.phone,
        'role', updated.role_key,
        'createdAt', floor(extract(epoch FROM updated.created_at) * 1000)::bigint,
        'updatedAt', floor(extract(epoch FROM updated.updated_at) * 1000)::bigint
    )
    FROM updated
$$;

-- 用户删除：禁止删除最后一个管理员，防止管理面锁死
CREATE OR REPLACE FUNCTION public.auth_admin_user_delete(p_uid text)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH deleted AS (
        DELETE FROM cbos.users AS u
        WHERE u.uid = p_uid
          AND NOT (
              u.role_key = 'admin'
              AND (SELECT count(*) FROM cbos.users AS other WHERE other.role_key = 'admin') <= 1
          )
        RETURNING u.uid
    )
    SELECT jsonb_build_object('uid', uid) FROM deleted
$$;

-- 角色列表：包含内联权限码数组与绑定用户数
CREATE OR REPLACE FUNCTION public.auth_admin_role_list()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'key', r.key,
                'name', r.name,
                'description', r.description,
                'permissions', r.permissions,
                'userCount', (SELECT count(*)::int FROM cbos.users AS u WHERE u.role_key = r.key),
                'createdAt', floor(extract(epoch FROM r.created_at) * 1000)::bigint,
                'updatedAt', floor(extract(epoch FROM r.updated_at) * 1000)::bigint
            )
            ORDER BY r.key ASC
        ),
        '[]'::jsonb
    )
    FROM cbos.roles AS r
$$;

-- 创建角色：权限码须在字典中存在，主键冲突返回 NULL
CREATE OR REPLACE FUNCTION public.auth_admin_role_create(
    p_key text,
    p_name text,
    p_description text,
    p_permissions jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_permissions jsonb := COALESCE(p_permissions, '[]'::jsonb);
    v_invalid text;
BEGIN
    IF jsonb_typeof(v_permissions) <> 'array' THEN
        RAISE EXCEPTION '权限列表格式不合法';
    END IF;
    SELECT key INTO v_invalid
    FROM jsonb_array_elements_text(v_permissions) AS key
    WHERE NOT EXISTS (SELECT 1 FROM cbos.permissions AS p WHERE p.key = key)
    LIMIT 1;
    IF v_invalid IS NOT NULL THEN
        RAISE EXCEPTION '权限码不存在: %', v_invalid;
    END IF;
    INSERT INTO cbos.roles (key, name, description, permissions)
    VALUES (p_key, p_name, COALESCE(p_description, ''), v_permissions)
    ON CONFLICT (key) DO NOTHING;
    IF NOT FOUND THEN RETURN NULL; END IF;
    RETURN jsonb_build_object(
        'key', p_key,
        'name', p_name,
        'description', COALESCE(p_description, ''),
        'permissions', v_permissions,
        'userCount', 0,
        'createdAt', floor(extract(epoch FROM NOW()) * 1000)::bigint,
        'updatedAt', floor(extract(epoch FROM NOW()) * 1000)::bigint
    );
END;
$$;

-- 角色资料更新：key 不可变更
CREATE OR REPLACE FUNCTION public.auth_admin_role_update(p_key text, p_name text, p_description text)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH updated AS (
        UPDATE cbos.roles AS r
        SET name = p_name,
            description = COALESCE(p_description, r.description),
            updated_at = NOW()
        WHERE r.key = p_key
        RETURNING r.key, r.name, r.description, r.permissions, r.created_at, r.updated_at
    )
    SELECT jsonb_build_object(
        'key', updated.key,
        'name', updated.name,
        'description', updated.description,
        'permissions', updated.permissions,
        'userCount', (SELECT count(*)::int FROM cbos.users AS u WHERE u.role_key = updated.key),
        'createdAt', floor(extract(epoch FROM updated.created_at) * 1000)::bigint,
        'updatedAt', floor(extract(epoch FROM updated.updated_at) * 1000)::bigint
    )
    FROM updated
$$;

-- 角色删除：保护内置角色与已绑定用户的角色
CREATE OR REPLACE FUNCTION public.auth_admin_role_delete(p_key text)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH deleted AS (
        DELETE FROM cbos.roles AS r
        WHERE r.key = p_key
          AND r.key NOT IN ('admin', 'user')
          AND NOT EXISTS (SELECT 1 FROM cbos.users AS u WHERE u.role_key = r.key)
        RETURNING r.key
    )
    SELECT jsonb_build_object('key', key) FROM deleted
$$;

-- 角色权限原子覆盖：校验全部权限码在字典中存在，角色不存在返回 NULL
CREATE OR REPLACE FUNCTION public.auth_admin_role_set_permissions(p_key text, p_permissions jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_invalid text;
BEGIN
    IF jsonb_typeof(p_permissions) <> 'array' THEN
        RAISE EXCEPTION '权限列表格式不合法';
    END IF;
    SELECT key INTO v_invalid
    FROM jsonb_array_elements_text(p_permissions) AS key
    WHERE NOT EXISTS (SELECT 1 FROM cbos.permissions AS p WHERE p.key = key)
    LIMIT 1;
    IF v_invalid IS NOT NULL THEN
        RAISE EXCEPTION '权限码不存在: %', v_invalid;
    END IF;
    UPDATE cbos.roles AS r
    SET permissions = p_permissions, updated_at = NOW()
    WHERE r.key = p_key;
    IF NOT FOUND THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('roleKey', p_key, 'permissions', p_permissions);
END;
$$;

-- 权限字典：按模块与 key 排序
CREATE OR REPLACE FUNCTION public.auth_admin_permission_list()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object('key', p.key, 'name', p.name, 'module', p.module)
            ORDER BY p.module ASC, p.key ASC
        ),
        '[]'::jsonb
    )
    FROM cbos.permissions AS p
$$;

REVOKE ALL ON FUNCTION public.auth_admin_user_list(text, int, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_admin_user_update(text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_admin_user_delete(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_admin_role_list() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_admin_role_create(text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_admin_role_update(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_admin_role_delete(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_admin_role_set_permissions(text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_admin_permission_list() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.auth_admin_user_list(text, int, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_admin_user_update(text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_admin_user_delete(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_admin_role_list() TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_admin_role_create(text, text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_admin_role_update(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_admin_role_delete(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_admin_role_set_permissions(text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_admin_permission_list() TO service_role;
