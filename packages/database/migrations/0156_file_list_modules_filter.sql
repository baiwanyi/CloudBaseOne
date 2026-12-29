-- ============================================================================
-- 0156_file_list_modules_filter：文件列表筛选支持多模块数组
-- 背景：/service/file/list 的 module 单选参数改为 modules 数组，支持前端多选模块筛选。
-- 处理：CREATE OR REPLACE file_list，按 modules 数组过滤（空数组或省略表示全部模块），
--       分页、关键词、排序与返回结构不变；不调整函数权限与归属。
-- 幂等：CREATE OR REPLACE，可重复执行。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.file_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_page integer := GREATEST(COALESCE(NULLIF(p_query->>'page', '')::integer, 1), 1);
    v_page_size integer := LEAST(GREATEST(COALESCE(NULLIF(p_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset integer := (v_page - 1) * v_page_size;
    v_modules text[] := '{}'::text[];
    v_keyword text := btrim(COALESCE(p_query->>'keyword', ''));
    v_result jsonb;
BEGIN
    IF jsonb_typeof(p_query->'modules') = 'array' THEN
        v_modules := ARRAY(SELECT jsonb_array_elements_text(p_query->'modules'));
    END IF;
    WITH filtered AS (
        SELECT f.* FROM cbos.file AS f
        WHERE f.tenant_id = p_tenant_id
          AND (cardinality(v_modules) = 0 OR f.module = ANY(v_modules))
          AND (v_keyword = ''
               OR position(lower(v_keyword) IN lower(f.file_name)) > 0
               OR position(lower(v_keyword) IN lower(f.storage_name)) > 0)
    ), paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((SELECT jsonb_agg(public._file_item_json(f) ORDER BY f.created_at DESC, f.id DESC)
            FROM paged AS f), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;
