-- ============================================================================
-- 0017_public_detail_by_public_id：公开详情 RPC 改按不可变 public_id 查询。
--
-- 说明：保持 (text, text, text) 签名与形参名不变（PostgreSQL 不允许 CREATE OR REPLACE 改形参名），
--       仅将匹配字段由 slug 改为 public_id；形参 p_slug 承载 public_id 值，仍强制过滤
--       status=published 且 visibility=public，仅返回字段白名单。
-- 安全：SECURITY DEFINER、固定 search_path、撤销 PUBLIC 执行权、仅授 service_role；入参走占位符。
-- 幂等：CREATE OR REPLACE 可重复执行。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.content_public_detail(p_tenant_id bigint, p_post_type text, p_slug text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(
        (
            SELECT jsonb_build_object(
                'id', p.id,
                'publicId', p.public_id,
                'slug', p.slug,
                'title', p.title,
                'content', p.content,
                'excerpt', p.excerpt,
                'publishedAt', to_char(p.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            )
            FROM cbos.posts AS p
            WHERE p.tenant_id = p_tenant_id
              AND p.post_type = p_post_type
              AND p.public_id = p_slug
              AND p.status = 'published'
              AND p.visibility = 'public'
            LIMIT 1
        ),
        'null'::jsonb
    )
$$;
