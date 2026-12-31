-- ============================================================================
-- 0168_admin_list_filters：后台内容列表支持标题关键词与分类筛选。
-- 约定：在 0167 字段基础上新增 p_keyword（标题包含匹配，大小写不敏感）与
--       p_category_id（category 分类法的 term_taxonomy id，0 表示不限）；
--       分页、排序与 total 统计按同一筛选条件计算；分类筛选经 term_relationships 关联判断。
-- 安全：SECURITY DEFINER、固定 search_path、全部参数化；撤销 PUBLIC 执行权、仅授 service_role；
--       追加默认值参数并删除旧 5 参数重载，同步更新权限签名。
-- 幂等：DROP IF EXISTS 与 CREATE OR REPLACE 可重复执行；空关键词与 0 分类等价于不筛选。
-- ============================================================================

DROP FUNCTION IF EXISTS public.content_admin_list(bigint, text, text, integer, integer);

CREATE OR REPLACE FUNCTION public.content_admin_list(
    p_tenant_id bigint,
    p_post_type text,
    p_status text,
    p_limit integer,
    p_offset integer,
    p_keyword text DEFAULT '',
    p_category_id bigint DEFAULT 0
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
        )
    )
$$;

REVOKE ALL ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer, text, bigint) TO service_role;
