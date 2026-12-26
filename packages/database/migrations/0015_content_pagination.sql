-- ============================================================================
-- 0015_content_pagination：管理端内容列表返回分页总数。
--
-- 说明：保持 content_admin_list 签名不变，返回 { items, total }；total 按同条件统计。
-- 安全：SECURITY DEFINER、固定 search_path、撤销 PUBLIC 执行权、仅授 service_role；入参走占位符。
-- 幂等：CREATE OR REPLACE 可重复执行，字段装配与原契约一致。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.content_admin_list(
    p_tenant_id bigint,
    p_post_type text,
    p_status text,
    p_limit integer,
    p_offset integer
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'items', COALESCE(
            (
                SELECT jsonb_agg(item ORDER BY item->>'updatedAt' DESC)
                FROM (
                    SELECT jsonb_build_object(
                        'id', p.id,
                        'slug', p.slug,
                        'title', p.title,
                        'excerpt', p.excerpt,
                        'status', p.status,
                        'visibility', p.visibility,
                        'updatedAt', to_char(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                    ) AS item
                    FROM cbos.posts AS p
                    WHERE p.tenant_id = p_tenant_id
                      AND p.post_type = p_post_type
                      AND (p_status = '' OR p.status = p_status)
                    ORDER BY p.updated_at DESC, p.id DESC
                    LIMIT LEAST(GREATEST(p_limit, 1), 100)
                    OFFSET GREATEST(p_offset, 0)
                ) AS listed
            ),
            '[]'::jsonb
        ),
        'total', (
            SELECT COUNT(*)::integer
            FROM cbos.posts AS p
            WHERE p.tenant_id = p_tenant_id
              AND p.post_type = p_post_type
              AND (p_status = '' OR p.status = p_status)
        )
    )
$$;

REVOKE ALL ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer) TO service_role;
