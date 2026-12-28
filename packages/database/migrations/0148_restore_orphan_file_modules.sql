-- ============================================================================
-- 0148_restore_orphan_file_modules：为存量文件补回缺失的归属模块目录
-- 背景：0140 收敛基座目录时删除了 avatar/product 目录行；若 cbos.file 已存在这些归属的文件，
--       会出现文件仍带模块键但目录缺失的孤儿归属。本迁移按 cbos.file 实际出现但目录缺失的模块键
--       生成目录行（label 使用模块键，source=admin，排序置后），不硬编码任何业务分类名。
-- 安全：仅写入 cbos.file_module，不修改既有目录与文件记录；可安全重复执行。
-- 幂等：NOT EXISTS + ON CONFLICT DO NOTHING；已存在目录不覆盖。
-- ============================================================================

INSERT INTO cbos.file_module (tenant_id, module_key, label, sort_order, status, policy, source, version)
SELECT DISTINCT f.tenant_id,
       f.module,
       f.module,
       100,
       1,
       '{}'::jsonb,
       'admin',
       1
FROM cbos.file AS f
WHERE f.module ~ '^[a-z][a-z0-9_]{0,31}$'
  AND NOT EXISTS (
      SELECT 1
      FROM cbos.file_module AS m
      WHERE m.tenant_id = f.tenant_id AND m.module_key = f.module
  )
ON CONFLICT (tenant_id, module_key) DO NOTHING;
