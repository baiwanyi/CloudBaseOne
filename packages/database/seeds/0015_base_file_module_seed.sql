-- ============================================================================
-- 0015_base_file_module_seed：基座内置文件归属模块种子。
-- 约定：基座仅内置 attachment（与 @packages/contracts BASE_FILE_MODULES 对齐），业务模块分类由模块 SQL 播种。
-- 幂等：ON CONFLICT (tenant_id, module_key) DO NOTHING，可重复执行。
-- ============================================================================

INSERT INTO cbos.file_module (tenant_id, module_key, label, sort_order, status, policy, source, version)
VALUES (1, 'attachment', '附件', 4, 1, '{}'::jsonb, 'base', 1)
ON CONFLICT (tenant_id, module_key) DO NOTHING;
