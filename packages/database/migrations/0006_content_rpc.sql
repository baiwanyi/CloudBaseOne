-- ============================================================================
-- 0006_content_rpc：供云函数经 CloudBase PG SDK（PostgREST RPC）访问 cms 内容域
--
-- 说明：共享 PG 无 TCP 连接串，云函数经 app.rdb() + API Key 调用 public 下的 RPC。
-- 公开读取：只返回 status=published 且 visibility=public 的内容，字段白名单经 jsonb_build_object 控制。
-- 安全：全部 SECURITY DEFINER、撤销 PUBLIC、仅授 service_role；表名限定 cms，入参一律走占位符。
-- 幂等：CREATE OR REPLACE 可重复执行；授权语句可重复执行。
-- ============================================================================

-- 公开列表：按租户 + 类型读取已发布公开内容，分页并限制单页上限
CREATE OR REPLACE FUNCTION public.content_public_list(
    p_tenant_id bigint,
    p_post_type text,
    p_limit integer,
    p_offset integer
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
            'slug', p.slug,
            'title', p.title,
            'excerpt', p.excerpt,
            'publishedAt', to_char(p.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) AS item
        FROM cbos.posts AS p
        WHERE p.tenant_id = p_tenant_id
          AND p.post_type = p_post_type
          AND p.status = 'published'
          AND p.visibility = 'public'
        ORDER BY p.published_at DESC, p.id DESC
        LIMIT LEAST(GREATEST(p_limit, 1), 100)
        OFFSET GREATEST(p_offset, 0)
    ) AS listed
$$;

-- 公开详情：按 slug 读取单条已发布公开内容（不含元数据）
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
                'slug', p.slug,
                'title', p.title,
                'content', p.content,
                'excerpt', p.excerpt,
                'publishedAt', to_char(p.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            )
            FROM cbos.posts AS p
            WHERE p.tenant_id = p_tenant_id
              AND p.post_type = p_post_type
              AND p.slug = p_slug
              AND p.status = 'published'
              AND p.visibility = 'public'
            LIMIT 1
        ),
        'null'::jsonb
    )
$$;

-- 管理列表：按租户读取全部状态（供后台管理，调用方须已通过会话权限校验）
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
    SELECT COALESCE(jsonb_agg(item ORDER BY item->>'updatedAt' DESC), '[]'::jsonb)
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
$$;

-- 管理详情：按 ID 读取单条（含正文与元数据白名单）
CREATE OR REPLACE FUNCTION public.content_admin_get(p_tenant_id bigint, p_post_id bigint)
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
                'slug', p.slug,
                'title', p.title,
                'content', p.content,
                'excerpt', p.excerpt,
                'status', p.status,
                'visibility', p.visibility,
                'meta', COALESCE(
                    (SELECT jsonb_object_agg(m.meta_key, m.meta_value)
                     FROM cbos.postmeta AS m
                     WHERE m.tenant_id = p.tenant_id AND m.post_id = p.id),
                    '{}'::jsonb
                )
            )
            FROM cbos.posts AS p
            WHERE p.tenant_id = p_tenant_id AND p.id = p_post_id
            LIMIT 1
        ),
        'null'::jsonb
    )
$$;

-- 管理写入：新建或更新内容（slug 唯一冲突时由调用方捕获）
CREATE OR REPLACE FUNCTION public.content_admin_upsert(
    p_tenant_id bigint,
    p_post_id bigint,
    p_post_type text,
    p_slug text,
    p_title text,
    p_content text,
    p_excerpt text,
    p_status text,
    p_visibility text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id bigint;
BEGIN
    IF p_post_id > 0 THEN
        UPDATE cbos.posts AS p SET
            slug = p_slug,
            title = p_title,
            content = p_content,
            excerpt = p_excerpt,
            status = p_status,
            visibility = p_visibility,
            published_at = CASE WHEN p_status = 'published' AND p.published_at IS NULL THEN NOW() ELSE p.published_at END,
            updated_at = NOW()
        WHERE p.tenant_id = p_tenant_id AND p.id = p_post_id
        RETURNING p.id INTO v_id;
    ELSE
        INSERT INTO cbos.posts (tenant_id, post_type, slug, title, content, excerpt, status, visibility, published_at)
        VALUES (
            p_tenant_id, p_post_type, p_slug, p_title, p_content, p_excerpt, p_status, p_visibility,
            CASE WHEN p_status = 'published' THEN NOW() ELSE NULL END
        )
        RETURNING id INTO v_id;
    END IF;
    RETURN jsonb_build_object('id', v_id);
END $$;

-- 管理删除：硬删除内容及其级联元数据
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

-- 管理发布：单独切换状态，写入首次发布时间
CREATE OR REPLACE FUNCTION public.content_admin_publish(p_tenant_id bigint, p_post_id bigint, p_status text)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH updated AS (
        UPDATE cbos.posts SET
            status = p_status,
            published_at = CASE WHEN p_status = 'published' AND published_at IS NULL THEN NOW() ELSE published_at END,
            updated_at = NOW()
        WHERE tenant_id = p_tenant_id AND id = p_post_id
        RETURNING id
    )
    SELECT jsonb_build_object('id', id) FROM updated
$$;

-- 分类法列表：按租户读取分类/标签树
CREATE OR REPLACE FUNCTION public.content_term_list(p_tenant_id bigint, p_taxonomy text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY item->>'name'), '[]'::jsonb)
    FROM (
        SELECT jsonb_build_object(
            'id', tt.id,
            'termId', tt.term_id,
            'name', t.name,
            'slug', t.slug,
            'parentId', tt.parent_id,
            'count', tt.count
        ) AS item
        FROM cbos.term_taxonomy AS tt
        JOIN cbos.terms AS t ON t.id = tt.term_id AND t.tenant_id = tt.tenant_id
        WHERE tt.tenant_id = p_tenant_id AND tt.taxonomy = p_taxonomy
    ) AS listed
$$;

-- 公开分类列表：仅返回有关联内容的分类
CREATE OR REPLACE FUNCTION public.content_term_public_list(p_tenant_id bigint, p_taxonomy text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY item->>'name'), '[]'::jsonb)
    FROM (
        SELECT jsonb_build_object('id', tt.id, 'name', t.name, 'slug', t.slug, 'count', tt.count) AS item
        FROM cbos.term_taxonomy AS tt
        JOIN cbos.terms AS t ON t.id = tt.term_id AND t.tenant_id = tt.tenant_id
        WHERE tt.tenant_id = p_tenant_id
          AND tt.taxonomy = p_taxonomy
          AND tt.count > 0
    ) AS listed
$$;

REVOKE ALL ON FUNCTION public.content_public_list(bigint, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_public_detail(bigint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_get(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_delete(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_publish(bigint, bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_term_list(bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_term_public_list(bigint, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.content_public_list(bigint, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_public_detail(bigint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_get(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_delete(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_publish(bigint, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_term_list(bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_term_public_list(bigint, text) TO service_role;
