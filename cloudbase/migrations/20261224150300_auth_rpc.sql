-- ============================================================================
-- 0004_auth_rpc：认证域 RPC（供云函数经 CloudBase PG SDK 访问 cms 认证表）
--
-- 说明：个人版共享 PG 不提供 TCP 连接串，云函数改用 app.rdb() + API Key 经网关调用。
-- PostgREST 仅暴露 public schema，因此以 SECURITY DEFINER 函数封装 cms 表的读写。
-- 安全：全部函数撤销 PUBLIC 执行权限，仅授予 service_role；函数内表名限定 cms，入参走占位符。
-- 幂等：CREATE OR REPLACE 可重复执行。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.auth_dir_user_role(p_uid text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, "cbos"
AS $$
    SELECT jsonb_build_object(
        'role_key',
        (SELECT u.role_key FROM "cbos".users AS u WHERE u.uid = p_uid LIMIT 1)
    )
$$;
CREATE OR REPLACE FUNCTION public.auth_dir_permission_keys()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, "cbos"
AS $$
    SELECT COALESCE(jsonb_agg(p.key ORDER BY p.key), '[]'::jsonb)
    FROM "cbos".permissions AS p
$$;
CREATE OR REPLACE FUNCTION public.auth_dir_role_permissions(p_role text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, "cbos"
AS $$
    SELECT COALESCE(
        (SELECT r.permissions FROM "cbos".roles AS r WHERE r.key = p_role LIMIT 1),
        '[]'::jsonb
    )
$$;
CREATE OR REPLACE FUNCTION public.auth_dir_ensure_user(
    p_uid text,
    p_email text,
    p_nickname text,
    p_avatar text
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, "cbos"
AS $$
    WITH upserted AS (
        INSERT INTO "cbos".users (uid, email, nickname, avatar)
        VALUES (
            p_uid,
            p_email,
            CASE WHEN p_nickname <> '' THEN p_nickname ELSE '用户' || substring(p_uid FOR 6) END,
            p_avatar
        )
        ON CONFLICT (uid) DO UPDATE SET
            email = CASE WHEN p_email <> '' THEN p_email ELSE "cbos".users.email END,
            nickname = CASE WHEN p_nickname <> '' THEN p_nickname ELSE "cbos".users.nickname END,
            avatar = CASE WHEN p_avatar <> '' THEN p_avatar ELSE "cbos".users.avatar END,
            updated_at = NOW()
        RETURNING uid
    )
    SELECT jsonb_build_object('uid', uid) FROM upserted
$$;
-- 用户记录读取：角色、资料与密码变更毫秒时间戳（未设置时为 JSON null）
CREATE OR REPLACE FUNCTION public.auth_dir_user_record(p_uid text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, "cbos"
AS $$
    SELECT jsonb_build_object(
        'role_key', u.role_key,
        'email', u.email,
        'nickname', u.nickname,
        'avatar', u.avatar,
        'password_changed_at',
        CASE
            WHEN u.password_changed_at IS NULL THEN NULL
            ELSE floor(extract(epoch FROM u.password_changed_at) * 1000)::bigint
        END
    )
    FROM "cbos".users AS u
    WHERE u.uid = p_uid
    LIMIT 1
$$;
-- 标记密码已变更：写入服务端当前时间并返回毫秒时间戳
CREATE OR REPLACE FUNCTION public.auth_dir_mark_password_changed(p_uid text)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, "cbos"
AS $$
    WITH updated AS (
        UPDATE "cbos".users AS u
        SET password_changed_at = clock_timestamp(),
            updated_at = NOW()
        WHERE u.uid = p_uid
        RETURNING u.uid, u.password_changed_at
    )
    SELECT jsonb_build_object(
        'uid', updated.uid,
        'password_changed_at', floor(extract(epoch FROM updated.password_changed_at) * 1000)::bigint
    )
    FROM updated
$$;
-- 按 uid 更新角色：角色须存在于 "cbos".roles
CREATE OR REPLACE FUNCTION public.auth_dir_update_user_role(p_uid text, p_role text)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, "cbos"
AS $$
    WITH updated AS (
        UPDATE "cbos".users AS u
        SET role_key = p_role,
            updated_at = NOW()
        WHERE u.uid = p_uid
          AND EXISTS (SELECT 1 FROM "cbos".roles AS r WHERE r.key = p_role)
        RETURNING u.uid, u.role_key
    )
    SELECT jsonb_build_object('uid', updated.uid, 'role_key', updated.role_key)
    FROM updated
$$;
REVOKE ALL ON FUNCTION public.auth_dir_user_role(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_dir_permission_keys() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_dir_role_permissions(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_dir_ensure_user(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_dir_user_record(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_dir_mark_password_changed(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_dir_update_user_role(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_dir_user_role(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_dir_permission_keys() TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_dir_role_permissions(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_dir_ensure_user(text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_dir_user_record(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_dir_mark_password_changed(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_dir_update_user_role(text, text) TO service_role;