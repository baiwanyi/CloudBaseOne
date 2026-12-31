-- ============================================================================
-- 0167_admin_list_meta：后台内容列表补充分类名称与发布时间。
-- 约定：items 每项新增 categories（已关联 category 分类法名称数组，按名称排序）与 publishedAt（UTC ISO 或 null）；
--       列表仍按 updated_at 倒序，统计、分页与筛选语义不变；分类取自 term_relationships → term_taxonomy → terms。
-- 安全：SECURITY DEFINER、固定 search_path、入参全部参数化；撤销 PUBLIC 执行权、仅授 service_role。
-- 幂等：CREATE OR REPLACE 与固定签名可重复执行；未关联分类时 categories 返回空数组，未发布时 publishedAt 为 null。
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
                        'publicId', p.public_id,
                        'slug', p.slug,
                        'title', p.title,
                        'excerpt', p.excerpt,
                        'status', p.status,
                        'visibility', p.visibility,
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
                        'categories', COALESCE(
                            (
                                SELECT jsonb_agg(t.name ORDER BY t.name)
                                FROM cbos.term_relationships AS tr
                                JOIN cbos.term_taxonomy AS tt
                                  ON tt.tenant_id = tr.tenant_id
                                 AND tt.id = tr.term_taxonomy_id
                                JOIN cbos.terms AS t
                                  ON t.tenant_id = tt.tenant_id
                                 AND t.id = tt.term_id
                                WHERE tr.tenant_id = p.tenant_id
                                  AND tr.post_id = p.id
                                  AND tt.taxonomy = 'category'
                            ),
                            '[]'::jsonb
                        ),
                        'publishedAt', CASE
                            WHEN p.published_at IS NULL THEN NULL
                            ELSE to_char(p.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                        END,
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
