-- ============================================================================
-- 0016_content_public_id：为内容增加不可变公开标识，供管理编辑页按 publicId 定位。
--
-- 说明：public_id 全局唯一且由数据库生成 UUID v4，内部数字 id 继续用于写入与媒体关联；
--       管理详情 RPC 入参改为 public_id，列表与公开详情一并返回 publicId。
-- 安全：SECURITY DEFINER、固定 search_path、撤销 PUBLIC 执行权、仅授 service_role；入参走占位符。
-- 幂等：ALTER/CREATE OR REPLACE 可重复执行；存量回填仅针对空值。
-- ============================================================================

ALTER TABLE cbos.posts ADD COLUMN IF NOT EXISTS public_id TEXT;
UPDATE cbos.posts SET public_id = gen_random_uuid()::text WHERE public_id IS NULL;
ALTER TABLE cbos.posts ALTER COLUMN public_id SET NOT NULL;
ALTER TABLE cbos.posts ALTER COLUMN public_id SET DEFAULT gen_random_uuid()::text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_cbos_posts_public_id ON cbos.posts (public_id);

-- 公开列表：增加 publicId 字段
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
            'publicId', p.public_id,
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

-- 公开详情：增加 publicId 字段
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
              AND p.slug = p_slug
              AND p.status = 'published'
              AND p.visibility = 'public'
            LIMIT 1
        ),
        'null'::jsonb
    )
$$;

-- 管理列表：增加 publicId 字段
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

-- 管理详情：按 public_id 读取单条（含正文与元数据白名单）
DROP FUNCTION IF EXISTS public.content_admin_get(bigint, bigint);
CREATE OR REPLACE FUNCTION public.content_admin_get(p_tenant_id bigint, p_public_id text)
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
            WHERE p.tenant_id = p_tenant_id AND p.public_id = p_public_id
            LIMIT 1
        ),
        'null'::jsonb
    )
$$;

-- 管理写入：返回内部 id 与不可变 publicId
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
    v_public_id text;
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
        RETURNING p.id, p.public_id INTO v_id, v_public_id;
    ELSE
        INSERT INTO cbos.posts (tenant_id, post_type, slug, title, content, excerpt, status, visibility, published_at)
        VALUES (
            p_tenant_id, p_post_type, p_slug, p_title, p_content, p_excerpt, p_status, p_visibility,
            CASE WHEN p_status = 'published' THEN NOW() ELSE NULL END
        )
        RETURNING id, public_id INTO v_id, v_public_id;
    END IF;
    RETURN jsonb_build_object('id', v_id, 'publicId', v_public_id);
END $$;

REVOKE ALL ON FUNCTION public.content_admin_get(bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.content_admin_get(bigint, text) TO service_role;
