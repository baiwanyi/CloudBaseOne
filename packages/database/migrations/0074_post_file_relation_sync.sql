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
