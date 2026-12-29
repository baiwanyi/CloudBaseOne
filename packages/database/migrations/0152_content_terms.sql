-- ============================================================================
-- 0152_content_terms：内容与分类/标签关联的读写。
--
-- 说明：管理详情返回已关联分类/标签的 term_taxonomy id 列表；管理写入接收 termIds 并整体替换关联，
--       仅接受 category 与 tag 两种分类法，写入后重算该租户分类/标签计数。
-- 安全：SECURITY DEFINER、固定 search_path、撤销 PUBLIC 执行权、仅授 service_role；入参数值化与 JSONB 解析。
-- 幂等：CREATE OR REPLACE 与 DROP IF EXISTS 可重复执行；重复写入先清空当前内容关联再按白名单重建。
-- ============================================================================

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
                ),
                'termIds', COALESCE(
                    (SELECT jsonb_agg(tr.term_taxonomy_id ORDER BY tr.term_taxonomy_id)
                     FROM cbos.term_relationships AS tr
                     WHERE tr.tenant_id = p.tenant_id AND tr.post_id = p.id),
                    '[]'::jsonb
                )
            )
            FROM cbos.posts AS p
            WHERE p.tenant_id = p_tenant_id AND p.public_id = p_public_id
            LIMIT 1
        ),
        'null'::jsonb
    )
$$;

DROP FUNCTION IF EXISTS public.content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text);

CREATE OR REPLACE FUNCTION public.content_admin_upsert(
    p_tenant_id bigint,
    p_post_id bigint,
    p_post_type text,
    p_slug text,
    p_title text,
    p_content text,
    p_excerpt text,
    p_status text,
    p_visibility text,
    p_term_ids jsonb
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

    IF v_id IS NOT NULL THEN
        DELETE FROM cbos.term_relationships AS tr
        WHERE tr.tenant_id = p_tenant_id AND tr.post_id = v_id;

        INSERT INTO cbos.term_relationships (tenant_id, post_id, term_taxonomy_id)
        SELECT p_tenant_id, v_id, tt.id
        FROM cbos.term_taxonomy AS tt
        WHERE tt.tenant_id = p_tenant_id
          AND tt.taxonomy IN ('category', 'tag')
          AND tt.id IN (
              SELECT CAST(value AS bigint)
              FROM jsonb_array_elements_text(COALESCE(p_term_ids, '[]'::jsonb))
          )
        ON CONFLICT DO NOTHING;

        UPDATE cbos.term_taxonomy AS tt
        SET count = (
            SELECT COUNT(*)::integer
            FROM cbos.term_relationships AS tr
            WHERE tr.tenant_id = tt.tenant_id AND tr.term_taxonomy_id = tt.id
        )
        WHERE tt.tenant_id = p_tenant_id AND tt.taxonomy IN ('category', 'tag');
    END IF;

    RETURN jsonb_build_object('id', v_id, 'publicId', v_public_id);
END $$;

REVOKE ALL ON FUNCTION public.content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text, jsonb) TO service_role;
