-- ============================================================================
-- 0140_base_file_modules：基座文件归属目录收敛为 doc / attachment
-- 约定：avatar / product 属于业务模块分类，由业务模块经 fileModules 声明与模块 SQL 播种，
--       基座不再预置；已有文件引用不因目录收敛被删除。
-- 幂等：删除固定业务键并幂等补齐基座键，可重复执行。
-- ============================================================================

DELETE FROM cbos.file_module
WHERE tenant_id = 1 AND module_key IN ('avatar', 'product');

INSERT INTO cbos.file_module (tenant_id, module_key, label, sort_order, status)
VALUES
    (1, 'doc', '文档', 3, 1),
    (1, 'attachment', '附件', 4, 1)
ON CONFLICT (tenant_id, module_key) DO UPDATE SET
    label = EXCLUDED.label, sort_order = EXCLUDED.sort_order, updated_at = NOW();
