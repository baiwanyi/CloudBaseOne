-- ============================================================================
-- 0009_auth_password_changed：认证域密码变更时间与相关 RPC
--
-- 说明：为 cbos.users 增加 password_changed_at，供换票时校验 access_token iat
--       （改密前的旧令牌不可再换票）以及 RPC 读取/标记；其余资料字段不变。
-- 安全：新增/替换的 RPC 均撤销 PUBLIC 执行权限，仅授予 service_role；
--       函数内表名限定 cms，入参全部走占位符。
-- 幂等：ADD COLUMN IF NOT EXISTS 与 CREATE OR REPLACE，可重复执行。
-- ============================================================================

ALTER TABLE cbos.users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ NULL;

-- 用户记录补充 password_changed_at（毫秒时间戳，未设置时为 JSON null）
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
        'avatar', u.avatar,
        'password_changed_at',
        CASE
            WHEN u.password_changed_at IS NULL THEN NULL
            ELSE floor(extract(epoch FROM u.password_changed_at) * 1000)::bigint
        END
    )
    FROM cbos.users AS u
    WHERE u.uid = p_uid
    LIMIT 1
$$;

-- 标记密码已变更：写入服务端当前时间并返回毫秒时间戳
CREATE OR REPLACE FUNCTION public.auth_dir_mark_password_changed(p_uid text)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH updated AS (
        UPDATE cbos.users AS u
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
