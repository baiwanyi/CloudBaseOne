-- ============================================================================
-- 0169_admin_list_sort：后台内容列表支持标题与发布时间升降序。
-- 约定：在 0168 筛选参数基础上追加 p_sort（白名单：title_asc/title_desc/time_asc/time_desc，默认 time_desc）；
--       title_* 按 p.title 排序，time_* 按 p.published_at 排序且未发布排在最后，同值用 updated_at、id 倒序兜底；
--       分页切片与 jsonb 聚合使用同一排序条件，total 与筛选条件不变。
-- 安全：SECURITY DEFINER、固定 search_path、全部参数化；白名单之外的 p_sort 回落到默认时间倒序；
--       撤销 PUBLIC 执行权、仅授 service_role；删除旧 7 参数重载并同步更新权限签名。
-- 幂等：DROP IF EXISTS 与 CREATE OR REPLACE 可重复执行。
-- ============================================================================

DROP FUNCTION IF EXISTS public.content_admin_list(bigint, text, text, integer, integer, text, bigint);

CREATE OR REPLACE FUNCTION public.content_admin_list(
    p_tenant_id bigint,
    p_post_type text,
    p_status text,
    p_limit integer,
    p_offset integer,
    p_keyword text DEFAULT '',
    p_category_id bigint DEFAULT 0,
    p_sort text DEFAULT 'time_desc'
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
                SELECT jsonb_agg(
                    item ORDER BY
                        CASE WHEN p_sort = 'title_asc' THEN item->>'title' END ASC NULLS LAST,
                        CASE WHEN p_sort = 'title_desc' THEN item->>'title' END DESC NULLS LAST,
                        CASE WHEN p_sort = 'time_asc' THEN item->>'publishedAt' END ASC NULLS LAST,
                        CASE WHEN p_sort = 'time_desc' THEN item->>'publishedAt' END DESC NULLS LAST,
                        item->>'updatedAt' DESC,
                        (item->>'id')::bigint DESC
                )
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
                      AND (
                          btrim(COALESCE(p_keyword, '')) = ''
                          OR position(lower(btrim(p_keyword)) IN lower(p.title)) > 0
                      )
                      AND (
                          COALESCE(p_category_id, 0) <= 0
                          OR EXISTS (
                              SELECT 1
                              FROM cbos.term_relationships AS tr
                              JOIN cbos.term_taxonomy AS tt
                                ON tt.tenant_id = tr.tenant_id
                               AND tt.id = tr.term_taxonomy_id
                              WHERE tr.tenant_id = p.tenant_id
                                AND tr.post_id = p.id
                                AND tt.taxonomy = 'category'
                                AND tt.id = p_category_id
                          )
                      )
                    ORDER BY
                        CASE WHEN p_sort = 'title_asc' THEN p.title END ASC NULLS LAST,
                        CASE WHEN p_sort = 'title_desc' THEN p.title END DESC NULLS LAST,
                        CASE WHEN p_sort = 'time_asc' THEN p.published_at END ASC NULLS LAST,
                        CASE WHEN p_sort = 'time_desc' THEN p.published_at END DESC NULLS LAST,
                        p.updated_at DESC,
                        p.id DESC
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
              AND (
                  btrim(COALESCE(p_keyword, '')) = ''
                  OR position(lower(btrim(p_keyword)) IN lower(p.title)) > 0
              )
              AND (
                  COALESCE(p_category_id, 0) <= 0
                  OR EXISTS (
                      SELECT 1
                      FROM cbos.term_relationships AS tr
                      JOIN cbos.term_taxonomy AS tt
                        ON tt.tenant_id = tr.tenant_id
                       AND tt.id = tr.term_taxonomy_id
                      WHERE tr.tenant_id = p_tenant_id
                        AND tr.post_id = p.id
                        AND tt.taxonomy = 'category'
                        AND tt.id = p_category_id
                  )
              )
        )
    )
$$;

REVOKE ALL ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer, text, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer, text, bigint, text) TO service_role;
