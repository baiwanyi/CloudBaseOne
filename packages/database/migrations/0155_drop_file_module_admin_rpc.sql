-- ============================================================================
-- 0155_drop_file_module_admin_rpc：移除文件模块目录管理 RPC
-- 背景：模块目录改由 module.ts 声明与模块 SQL 迁移维护，不再提供管理端接口与可视化配置；
--       保留 file_module_list 公开目录查询与 file_record 模块策略校验能力。
-- 处理：删除模块管理列表、新增/更新、删除与声明同步四个 RPC；表结构与既有数据不变。
-- 幂等：DROP FUNCTION IF EXISTS，可重复执行。
-- ============================================================================

DROP FUNCTION IF EXISTS public.file_module_admin_list(bigint);
DROP FUNCTION IF EXISTS public.file_module_upsert(bigint, jsonb);
DROP FUNCTION IF EXISTS public.file_module_delete(bigint, text);
DROP FUNCTION IF EXISTS public.file_module_sync(bigint, jsonb);
