-- 0010_auth_role_manage：用户角色管理权限与角色更新 RPC

INSERT INTO cms.permissions (key, name, module) VALUES
    ('user:manage', '管理用户角色', 'auth')
ON CONFLICT (key) DO NOTHING;
UPDATE cms.roles
SET permissions = permissions || '["user:manage"]'::jsonb,
    updated_at = NOW()
WHERE key = 'admin'
  AND NOT (permissions ? 'user:manage');
CREATE OR REPLACE FUNCTION public.auth_dir_update_user_role(p_uid text, p_role text)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cms
AS $$
    WITH updated AS (
        UPDATE cms.users AS u
        SET role_key = p_role,
            updated_at = NOW()
        WHERE u.uid = p_uid
          AND EXISTS (SELECT 1 FROM cms.roles AS r WHERE r.key = p_role)
        RETURNING u.uid, u.role_key
    )
    SELECT jsonb_build_object('uid', updated.uid, 'role_key', updated.role_key)
    FROM updated
$$;
REVOKE ALL ON FUNCTION public.auth_dir_update_user_role(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_dir_update_user_role(text, text) TO service_role;