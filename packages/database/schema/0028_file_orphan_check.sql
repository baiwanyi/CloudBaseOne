-- ============================================================================
-- 0028_file_orphan_check：按对象路径批量查询已登记文件（供孤儿清理比对）
-- 复用约定：云函数经 RdbService.rpc 调用，p_tenant_id 由服务端身份推导，禁止客户端传入。
-- 安全：SECURITY DEFINER + 固定 search_path；仅返回传入路径中已登记的部分，撤销 PUBLIC 仅授 service_role。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.file_orphan_check(p_tenant_id bigint, p_paths text[])
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(DISTINCT f.storage_path), '[]'::jsonb)
    FROM cbos.file AS f
    WHERE f.tenant_id = p_tenant_id
      AND f.storage_path = ANY(COALESCE(p_paths, ARRAY[]::text[]))
$$;

REVOKE ALL ON FUNCTION public.file_orphan_check(bigint, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.file_orphan_check(bigint, text[]) TO service_role;
