-- ============================================================================
-- 0164_drop_menu_write_rpc：删除已下线菜单管理写入能力的两个数据库函数。
-- 背景：内容云函数已移除 /admin/menu/upsert 与 /admin/menu/delete 路由及其 RPC 封装，
--       菜单管理仅保留只读列表与发布/下线开关，写入函数无任何调用方。
-- 安全：两函数仅对 service_role 授权且无 HTTP 入口；DROP 将同时清理其执行权限。
-- 幂等：使用 DROP FUNCTION IF EXISTS，可重复执行。
-- ============================================================================

DROP FUNCTION IF EXISTS public.content_menu_upsert(
    bigint, bigint, text, text, text, text, text, text, integer, integer, bigint
);
DROP FUNCTION IF EXISTS public.content_menu_delete(bigint, bigint);
