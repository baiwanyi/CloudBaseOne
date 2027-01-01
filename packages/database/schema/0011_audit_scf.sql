-- ============================================================================
-- 0011_audit_scf：审计 SCF 配置最终态
-- 归纳来源：0006_audit_scf
-- 约束：按文件名升序执行；租户归属表启用 FORCE RLS，RPC 为 SECURITY DEFINER 且仅授 service_role；
--       业务查询一律参数化，禁止 SQL 拼接，tenant_id 由云函数按登录会话推导。
-- ============================================================================

-- ============================================================================
-- 0006_audit_scf：审计失败队列巡检所需的扩展与触发函数
--
-- 说明：tencentdb_scf 通过 SQL 安全受控调用 CloudBase 云函数网关 /v1/functions/<函数名>；
--       环境 ID 与 API Key 由 tencentdb_scf.set_cloudbase_env_id / set_cloudbase_api_key 配置，不入库。
-- 幂等：CREATE EXTENSION IF NOT EXISTS 与 CREATE OR REPLACE FUNCTION 可重复执行。
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS tencentdb_scf;

CREATE OR REPLACE FUNCTION public.trigger_audit_failed_queue()
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM tencentdb_scf.tencentdb_scf_post(
        path := '/v1/functions/auditor',
        headers := '{}'::jsonb,
        body := json_build_object('action', 'cleanup', 'timestamp', now()::text)::text,
        sync := false,
        timeout_milliseconds := 15000
    );
END;
$$;
