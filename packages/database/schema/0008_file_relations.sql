-- ============================================================================
-- 0008_file_relations：文件-内容关系同步、触发器与孤儿文件检查最终态
-- 归纳来源：0026_file_relation_entity_sync、0027_post_file_relation_sync、0028_file_orphan_check
-- 约束：按文件名升序执行；租户归属表启用 FORCE RLS，RPC 为 SECURITY DEFINER 且仅授 service_role；
--       业务查询一律参数化，禁止 SQL 拼接，tenant_id 由云函数按登录会话推导。
-- ============================================================================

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

-- ============================================================================
-- 0027_post_file_relation_sync：内容主体正文图片变更时同步 file_relation 引用
-- 复用约定：复用 0026 的 _file_urls_from_text 提取正文图片 URL，并调用 file_relation_sync 同步 post/content。
-- 安全：SECURITY DEFINER + 固定 search_path；触发器函数撤销 PUBLIC 仅授 service_role。
-- 幂等：CREATE OR REPLACE / DROP TRIGGER IF EXISTS；删除内容或清空正文时移除旧引用。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.sync_post_file_relations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM public.file_relation_sync(OLD.tenant_id, 'post', OLD.id, 'content', ARRAY[]::text[]);
        RETURN OLD;
    END IF;
    PERFORM public.file_relation_sync(NEW.tenant_id, 'post', NEW.id, 'content', public._file_urls_from_text(NEW.content));
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_post_file_relations ON cbos.posts;
CREATE TRIGGER trg_post_file_relations
AFTER INSERT OR UPDATE OF content OR DELETE ON cbos.posts
FOR EACH ROW EXECUTE FUNCTION public.sync_post_file_relations();

-- 权限授权：撤销 PUBLIC，仅 service_role 可显式调用
REVOKE ALL ON FUNCTION public.sync_post_file_relations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_post_file_relations() TO service_role;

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
