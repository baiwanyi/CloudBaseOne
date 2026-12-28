-- ============================================================================
-- 0035_snapshot_allowed_table：快照导出/恢复可操作表白名单配置
-- 复用约定：基座与业务模块在模块 SQL 中登记表名；ops_snapshot_export / ops_snapshot_restore
--           从本表读取白名单，不再在函数体内硬编码业务表。
-- 安全：表名受格式约束；仅函数 SECURITY DEFINER 访问，不向匿名或客户端开放；不含租户数据列。
-- 幂等：CREATE TABLE IF NOT EXISTS / INSERT ... ON CONFLICT DO NOTHING。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.snapshot_allowed_table (
    table_name TEXT PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_snapshot_allowed_table_name CHECK (table_name ~ '^[a-z][a-z0-9_]{0,62}$')
);

REVOKE ALL ON TABLE cbos.snapshot_allowed_table FROM PUBLIC;

INSERT INTO cbos.snapshot_allowed_table (table_name)
VALUES
    ('system_config'),
    ('system_config_history'),
    ('file'),
    ('file_relation'),
    ('posts'),
    ('postmeta'),
    ('terms'),
    ('term_taxonomy'),
    ('term_relationships'),
    ('termmeta'),
    ('static_sites'),
    ('static_site_templates'),
    ('static_site_contents'),
    ('static_site_builds'),
    ('static_site_build_pages')
ON CONFLICT (table_name) DO NOTHING;
