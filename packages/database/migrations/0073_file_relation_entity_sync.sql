-- ============================================================================
-- 0026_file_relation_entity_sync：文件引用 URL 提取公共函数（Markdown 图片与 HTML img src）
-- 复用约定：内容与业务模块触发器通过 public._file_urls_from_text 提取正文图片 URL 后调用 file_relation_sync；
--           业务实体（如商品/分类/品牌/SKU）的触发器与图集提取函数归业务模块 SQL，不再由基座承载。
-- 安全：SECURITY DEFINER/固定 search_path 的函数仅 service_role 可执行；本函数为 IMMUTABLE 纯函数并撤销 PUBLIC。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行；撤销 PUBLIC 仅授 service_role。
-- ============================================================================

-- 提取富文本中的图片 URL（Markdown 图片与 HTML img src），去重并限制 200 条
CREATE OR REPLACE FUNCTION public._file_urls_from_text(p_text text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
    SELECT COALESCE(array_agg(DISTINCT limited.url), ARRAY[]::text[])
    FROM (
        SELECT matched.url
        FROM (
            SELECT m[1]::text AS url
            FROM regexp_matches(
                COALESCE(p_text, ''),
                $regex$(?:src\s*=\s*["']|!\[[^\]]*\]\()\s*(https?://[^\s"'<>)]+)$regex$,
                'gi'
            ) AS m
        ) AS matched
        WHERE matched.url <> '' AND length(matched.url) <= 1024
        LIMIT 200
    ) AS limited
$$;

-- 权限授权：撤销 PUBLIC，仅 service_role 可显式调用
REVOKE ALL ON FUNCTION public._file_urls_from_text(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._file_urls_from_text(text) TO service_role;
