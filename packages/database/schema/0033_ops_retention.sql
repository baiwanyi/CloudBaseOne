-- ============================================================================
-- 0033_ops_retention：运维保留期读取 RPC（从 system_config 读取并校验日志/快照保留天数）
-- 复用约定：auditor 清理任务经 RdbService.rpc 调用；配置缺失、停用或越界时回落到默认值 90/30 天。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；只读不修改配置。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ops_retention_settings(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'logRetentionDays', COALESCE((
            SELECT CASE
                WHEN c.config_value ~ '^[0-9]{1,4}$' AND c.config_value::integer BETWEEN 1 AND 3650
                    THEN c.config_value::integer
                ELSE 90
            END
            FROM cbos.system_config AS c
            WHERE c.tenant_id = p_tenant_id AND c.config_key = 'log_retention_days' AND c.status = 1
        ), 90),
        'snapshotRetentionDays', COALESCE((
            SELECT CASE
                WHEN c.config_value ~ '^[0-9]{1,4}$' AND c.config_value::integer BETWEEN 1 AND 3650
                    THEN c.config_value::integer
                ELSE 30
            END
            FROM cbos.system_config AS c
            WHERE c.tenant_id = p_tenant_id AND c.config_key = 'snapshot_retention_days' AND c.status = 1
        ), 30)
    )
$$;

REVOKE ALL ON FUNCTION public.ops_retention_settings(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ops_retention_settings(bigint) TO service_role;
