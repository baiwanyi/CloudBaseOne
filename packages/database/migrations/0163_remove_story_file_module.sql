-- ============================================================================
-- 0163_remove_story_file_module：移除登录轮播管理移除后遗留的 story 文件模块行。
-- 背景：0157 为轮播配图写入 story 目录，0158 已删除轮播管理端；基座 BASE_FILE_MODULES 仅保留 attachment。
-- 安全：仅删除 source=base 的 story 目录行；删除前已确认线上无 module=story 的 cbos.file 记录。
-- 幂等：DELETE 精确匹配，可重复执行。
-- ============================================================================

DELETE FROM cbos.file_module
WHERE tenant_id = 1 AND module_key = 'story' AND source = 'base';
