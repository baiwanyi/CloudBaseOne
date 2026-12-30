-- ============================================================================
-- 0014_default_tenant_seed：默认租户种子。
-- 约定：与迁移 0048 的默认租户一致，写入 tenant_id=1 供身份解析与权限初始化使用。
-- 幂等：ON CONFLICT (id) DO NOTHING，可重复执行。
-- ============================================================================

INSERT INTO cbos.tenant (id, code, name, status)
VALUES (1, 'default', '默认租户', 'ACTIVE')
ON CONFLICT (id) DO NOTHING;
