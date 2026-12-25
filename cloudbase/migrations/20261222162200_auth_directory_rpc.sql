-- 0002+0003：认证域 RPC，供云函数经 CloudBase PG SDK 访问 cms 认证域
CREATE OR REPLACE FUNCTION public.auth_dir_user_role(p_uid text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms
AS $$
    SELECT jsonb_build_object('role_key', (SELECT u.role_key FROM cms.users AS u WHERE u.uid = p_uid LIMIT 1))
$$;
CREATE OR REPLACE FUNCTION public.auth_dir_permission_keys()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms
AS $$
    SELECT COALESCE(jsonb_agg(p.key ORDER BY p.key), '[]'::jsonb) FROM cms.permissions AS p
$$;
CREATE OR REPLACE FUNCTION public.auth_dir_role_permissions(p_role text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms
AS $$
    SELECT COALESCE((SELECT r.permissions FROM cms.roles AS r WHERE r.key = p_role LIMIT 1), '[]'::jsonb)
$$;
CREATE OR REPLACE FUNCTION public.auth_dir_ensure_user(p_uid text, p_email text, p_nickname text, p_avatar text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, cms
AS $$
    WITH upserted AS (
        INSERT INTO cms.users (uid, email, nickname, avatar)
        VALUES (p_uid, p_email,
            CASE WHEN p_nickname <> '' THEN p_nickname ELSE '用户' || substring(p_uid FOR 6) END,
            p_avatar)
        ON CONFLICT (uid) DO UPDATE SET
            email = CASE WHEN p_email <> '' THEN p_email ELSE cms.users.email END,
            nickname = CASE WHEN p_nickname <> '' THEN p_nickname ELSE cms.users.nickname END,
            avatar = CASE WHEN p_avatar <> '' THEN p_avatar ELSE cms.users.avatar END,
            updated_at = NOW()
        RETURNING uid
    )
    SELECT jsonb_build_object('uid', uid) FROM upserted
$$;
CREATE OR REPLACE FUNCTION public.auth_dir_user_record(p_uid text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms
AS $$
    SELECT jsonb_build_object('role_key', u.role_key, 'email', u.email, 'nickname', u.nickname, 'avatar', u.avatar)
    FROM cms.users AS u WHERE u.uid = p_uid LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.auth_dir_user_role(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_dir_permission_keys() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_dir_role_permissions(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_dir_ensure_user(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_dir_user_record(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_dir_user_role(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_dir_permission_keys() TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_dir_role_permissions(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_dir_ensure_user(text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_dir_user_record(text) TO service_role;