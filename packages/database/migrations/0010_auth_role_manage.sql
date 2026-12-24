-- ============================================================================
-- 0010_auth_role_manage：用户角色管理权限与角色更新 RPC
--
-- 说明：新增 user:manage 权限并授予 admin 角色；提供按 uid 更新角色（role_key）的 RPC。
-- 安全：函数撤销 PUBLIC 执行权限，仅授予 service_role；校验目标用户与角色存在，
--       函数内表名限定 cms，入参全部走占位符；角色合法性由 cbos.roles 外键与 EXISTS 共同约束。
-- 幂等：INSERT ON CONFLICT DO NOTHING 与 CREATE OR REPLACE，可重复执行。
-- ============================================================================

INSERT INTO cbos.permissions (key, name, module) VALUES
    ('user:manage', '管理用户角色', 'auth')
ON CONFLICT (key) DO NOTHING;

UPDATE cbos.roles
SET permissions = permissions || '["user:manage"]'::jsonb,
    updated_at = NOW()
WHERE key = 'admin'
  AND NOT (permissions ? 'user:manage');

CREATE OR REPLACE FUNCTION public.auth_dir_update_user_role(p_uid text, p_role text)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH updated AS (
        UPDATE cbos.users AS u
        SET role_key = p_role,
            updated_at = NOW()
        WHERE u.uid = p_uid
          AND EXISTS (SELECT 1 FROM cbos.roles AS r WHERE r.key = p_role)
        RETURNING u.uid, u.role_key
    )
    SELECT jsonb_build_object('uid', updated.uid, 'role_key', updated.role_key)
    FROM updated
$$;

REVOKE ALL ON FUNCTION public.auth_dir_update_user_role(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_dir_update_user_role(text, text) TO service_role;
