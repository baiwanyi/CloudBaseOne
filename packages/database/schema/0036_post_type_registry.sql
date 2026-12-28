-- ============================================================================
-- 0036_post_type_registry：自定义内容类型运行时注册表
-- 复用约定：业务模块在模块 SQL 中幂等写入定义 JSON；内容云函数经 post_type_list RPC 读取，
--           与内置 post/page/menu/revision 注册表合并后供管理端与公开端下发。
-- 安全：表启用 ENABLE + FORCE RLS 按 tenant_id 隔离；函数 SECURITY DEFINER + 固定 search_path，
--       撤销 PUBLIC 仅授 service_role；定义 JSONB 只含展示与能力声明，不含脚本或敏感数据。
-- 幂等：CREATE TABLE IF NOT EXISTS / CREATE POLICY 先 DROP 后建 / CREATE OR REPLACE FUNCTION。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.post_type (
    tenant_id    BIGINT NOT NULL,
    type_key     TEXT NOT NULL,
    definition   JSONB NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, type_key),
    CONSTRAINT ck_post_type_key CHECK (type_key ~ '^[a-z][a-z0-9_]{0,63}$'),
    CONSTRAINT ck_post_type_definition CHECK (jsonb_typeof(definition) = 'object')
);

ALTER TABLE cbos.post_type ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.post_type FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos.post_type;
CREATE POLICY tenant_isolation ON cbos.post_type
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

CREATE OR REPLACE FUNCTION public.post_type_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(definition ORDER BY type_key), '[]'::jsonb)
    FROM cbos.post_type
    WHERE tenant_id = p_tenant_id;
$$;

REVOKE ALL ON FUNCTION public.post_type_list(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.post_type_list(bigint) TO service_role;
