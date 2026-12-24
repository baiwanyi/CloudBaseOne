-- ============================================================================
-- 0003_auth_directory_record：补充用户记录读取 RPC（角色 + 资料列）
--
-- 说明：云函数通过 app.rdb().rpc('auth_dir_user_record') 读取 cbos.users 单行；
-- 本迁移不删除 0002 已创建的旧函数，只新增无副作用的只读函数。
-- 安全：撤销 PUBLIC 执行权限，仅授予 service_role；函数内表名限定 cms。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.auth_dir_user_record(p_uid text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'role_key', u.role_key,
        'email', u.email,
        'nickname', u.nickname,
        'avatar', u.avatar
    )
    FROM cbos.users AS u
    WHERE u.uid = p_uid
    LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.auth_dir_user_record(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_dir_user_record(text) TO service_role;
