-- ============================================================================
-- 0153_file_orphan_check_global：孤儿清理改为跨租户全局反查已登记路径
-- 背景：对象路径改为 uploads/{随机对象 ID}，不再携带租户段，孤儿比对需覆盖全部租户。
-- 复用约定：云函数经 RdbService.rpc 调用，传入待检查路径数组，仅返回其中已登记的部分。
-- 安全：SECURITY DEFINER + 固定 search_path；不返回路径以外的任何信息，撤销 PUBLIC 仅授 service_role。
-- 幂等：先 DROP 旧双参签名，再 CREATE OR REPLACE FUNCTION 可重复执行。
-- ============================================================================

DROP FUNCTION IF EXISTS public.file_orphan_check(bigint, text[]);

CREATE OR REPLACE FUNCTION public.file_orphan_check(p_paths text[])
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(DISTINCT f.storage_path), '[]'::jsonb)
    FROM cbos.file AS f
    WHERE f.storage_path = ANY(COALESCE(p_paths, ARRAY[]::text[]))
$$;

REVOKE ALL ON FUNCTION public.file_orphan_check(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.file_orphan_check(text[]) TO service_role;
