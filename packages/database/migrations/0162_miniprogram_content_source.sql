-- ============================================================================
-- 0162_miniprogram_content_source：小程序静态页原文读取 RPC（仅 page 分支）。
-- 约定：按 slug 读取已发布 page 内容，返回 postId/title/content/version，供服务端编译受控节点 AST。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；仅返回已发布页面。
-- 幂等：CREATE OR REPLACE FUNCTION 与授权语句可重复执行。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.miniprogram_content_source(
    p_tenant_id bigint,
    p_kind text,
    p_key text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_post cbos.posts%ROWTYPE;
BEGIN
    IF p_kind IS DISTINCT FROM 'page' THEN
        RETURN NULL;
    END IF;
    SELECT * INTO v_post FROM cbos.posts
    WHERE tenant_id = p_tenant_id AND post_type = 'page' AND slug = p_key AND status = 'published';
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    RETURN jsonb_build_object(
        'postId', v_post.id,
        'title', v_post.title,
        'content', v_post.content,
        'version', md5(v_post.updated_at::text)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.miniprogram_content_source(bigint, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.miniprogram_content_source(bigint, text, text) TO service_role;
