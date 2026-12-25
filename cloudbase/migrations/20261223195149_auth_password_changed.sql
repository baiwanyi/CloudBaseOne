-- 0009_auth_password_changed：认证域密码变更时间与相关 RPC

ALTER TABLE cms.users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ NULL;
CREATE OR REPLACE FUNCTION public.auth_dir_user_record(p_uid text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cms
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
    FROM cms.users AS u
    WHERE u.uid = p_uid
    LIMIT 1
$$;
CREATE OR REPLACE FUNCTION public.auth_dir_mark_password_changed(p_uid text)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cms
AS $$
    WITH updated AS (
        UPDATE cms.users AS u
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
REVOKE ALL ON FUNCTION public.auth_dir_user_record(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_dir_user_record(text) TO service_role;
REVOKE ALL ON FUNCTION public.auth_dir_mark_password_changed(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_dir_mark_password_changed(text) TO service_role;