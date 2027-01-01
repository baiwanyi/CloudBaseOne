-- ============================================================================
-- 0012_carousel：登录页轮播 RPC 最终态
-- 归纳来源：0085_carousel_rpc
-- 约束：按文件名升序执行；租户归属表启用 FORCE RLS，RPC 为 SECURITY DEFINER 且仅授 service_role；
--       业务查询一律参数化，禁止 SQL 拼接，tenant_id 由云函数按登录会话推导。
-- ============================================================================

-- ============================================================================
-- 0085_carousel_rpc：登录轮播「客户故事」分类已发布文章读取 RPC。
-- 复用约定：轮播内容直接复用 cbos.posts(post_type='post') 与 category 分类(slug='story')，
--           返回与 content_public_list 一致的 PublicPostItem 白名单字段，并附带封面 thumbnail。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；
--       公开列表仅返回已发布公开文章。
-- 幂等：CREATE OR REPLACE、DROP FUNCTION IF EXISTS、DELETE 菜单，可重复执行。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.carousel_public_list(
    p_tenant_id bigint,
    p_category_slug text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY item->>'publishedAt' DESC), '[]'::jsonb)
    FROM (
        SELECT jsonb_build_object(
            'id', p.id,
            'publicId', p.public_id,
            'slug', p.slug,
            'title', p.title,
            'excerpt', p.excerpt,
            'thumbnail', COALESCE(
                (
                    SELECT m.meta_value
                    FROM cbos.postmeta AS m
                    WHERE m.tenant_id = p.tenant_id
                      AND m.post_id = p.id
                      AND m.meta_key = 'thumbnail'
                    LIMIT 1
                ),
                ''
            ),
            'publishedAt', to_char(p.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) AS item
        FROM cbos.posts AS p
        JOIN cbos.term_relationships AS tr
            ON tr.tenant_id = p.tenant_id AND tr.post_id = p.id
        JOIN cbos.term_taxonomy AS tt
            ON tt.tenant_id = tr.tenant_id AND tt.id = tr.term_taxonomy_id AND tt.taxonomy = 'category'
        JOIN cbos.terms AS t
            ON t.tenant_id = tt.tenant_id AND t.id = tt.term_id AND t.slug = p_category_slug
        WHERE p.tenant_id = p_tenant_id
          AND p.post_type = 'post'
          AND p.status = 'published'
          AND p.visibility = 'public'
        ORDER BY p.published_at DESC, p.id DESC
        LIMIT 20
    ) AS listed
$$;

DROP FUNCTION IF EXISTS public._carousel_rows (bigint, text, boolean);
DROP FUNCTION IF EXISTS public.carousel_admin_list (bigint, text);
DROP FUNCTION IF EXISTS public.carousel_meta_upsert (bigint, bigint, text, jsonb);
DROP FUNCTION IF EXISTS public.carousel_reorder (bigint, text, jsonb);

-- 管理删除：与基础内容域一致，不再处理轮播图片文件引用
CREATE OR REPLACE FUNCTION public.content_admin_delete(p_tenant_id bigint, p_post_id bigint)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH removed AS (
        DELETE FROM cbos.posts WHERE tenant_id = p_tenant_id AND id = p_post_id RETURNING id
    )
    SELECT jsonb_build_object('id', id) FROM removed
$$;

REVOKE ALL ON FUNCTION public.carousel_public_list (bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.carousel_public_list (bigint, text) TO service_role;

-- 移除登录轮播后台菜单入口
DELETE FROM cbos.posts WHERE tenant_id = 1 AND post_type = 'menu' AND slug = '/content/login-carousel';
