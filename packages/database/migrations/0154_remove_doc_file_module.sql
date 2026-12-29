-- ============================================================================
-- 0154_remove_doc_file_module：移除基座“文档”模块，存量文档归属并入“附件”
-- 背景：基座文件目录收敛为单一默认模块 attachment，doc 不再作为内置分类；
--       上传与登记默认归入 attachment，业务模块仍可经 fileModules 扩展独立分类。
-- 处理：为仅存在 doc 目录的租户补齐 attachment 目录（不覆盖既有配置），
--       将 cbos.file 中 module='doc' 的记录改为 attachment，再删除 doc 目录行。
-- 安全：不改对象存储与文件引用关系；attachment 既有标签、排序、策略保持不变；
-- 可重复执行：attachment 已存在时跳过插入，doc 已不存在时更新与删除均为空操作。
-- ============================================================================

INSERT INTO cbos.file_module (tenant_id, module_key, label, sort_order, status, policy, source, version)
SELECT DISTINCT m.tenant_id, 'attachment', '附件', 4, 1, '{}'::jsonb, 'base', 1
FROM cbos.file_module AS m
WHERE m.module_key = 'doc'
ON CONFLICT (tenant_id, module_key) DO NOTHING;

UPDATE cbos.file
SET module = 'attachment'
WHERE module = 'doc';

DELETE FROM cbos.file_module
WHERE module_key = 'doc';
