-- ============================================================================
-- 0051_retire_legacy_auth：退役旧认证域表与目录/管理 RPC
--
-- 说明：身份认证已由 CloudBase Auth Bearer + tenant_user + tenant_auth_resolve 承载；
--       本迁移删除 cbos.users / roles / permissions / usermeta 及 16 个旧 SECURITY DEFINER RPC。
-- 幂等：全部 DROP ... IF EXISTS，可重复执行。
-- 安全：先删函数再删表，避免残留可经网关调用的旧管理入口。
-- ============================================================================

DROP FUNCTION IF EXISTS public.auth_dir_user_role(text);
DROP FUNCTION IF EXISTS public.auth_dir_permission_keys();
DROP FUNCTION IF EXISTS public.auth_dir_role_permissions(text);
DROP FUNCTION IF EXISTS public.auth_dir_ensure_user(text, text, text, text);
DROP FUNCTION IF EXISTS public.auth_dir_user_record(text);
DROP FUNCTION IF EXISTS public.auth_dir_mark_password_changed(text);
DROP FUNCTION IF EXISTS public.auth_dir_update_user_role(text, text);

DROP FUNCTION IF EXISTS public.auth_admin_user_list(text, int, int);
DROP FUNCTION IF EXISTS public.auth_admin_user_update(text, text, text, text, text);
DROP FUNCTION IF EXISTS public.auth_admin_user_delete(text);
DROP FUNCTION IF EXISTS public.auth_admin_role_list();
DROP FUNCTION IF EXISTS public.auth_admin_role_create(text, text, text, jsonb);
DROP FUNCTION IF EXISTS public.auth_admin_role_update(text, text, text);
DROP FUNCTION IF EXISTS public.auth_admin_role_delete(text);
DROP FUNCTION IF EXISTS public.auth_admin_role_set_permissions(text, jsonb);
DROP FUNCTION IF EXISTS public.auth_admin_permission_list();

DROP TABLE IF EXISTS cbos.usermeta;
DROP TABLE IF EXISTS cbos.users;
DROP TABLE IF EXISTS cbos.roles;
DROP TABLE IF EXISTS cbos.permissions;
