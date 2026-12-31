-- ============================================================================
-- 0165_post_thumbnail_meta：文章与页面封面缩略图元数据读写。
-- 约定：封面以 meta_key='thumbnail' 存 cbos.postmeta，meta_value 为媒体库图片 URL；
--       管理列表返回 thumbnail 字段，管理写入接收 p_thumbnail 并覆盖或清除该元数据。
-- 安全：SECURITY DEFINER、固定 search_path、撤销 PUBLIC 执行权、仅授 service_role；
--       新签名末尾追加带默认值的参数，并同步更新 REVOKE/GRANT 函数签名。
-- 幂等：CREATE OR REPLACE 可重复执行；空封面值删除既有元数据，避免残留。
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
    p_term_ids jsonb,
    p_thumbnail text DEFAULT ''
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
        DELETE FROM cbos.postmeta AS m
        WHERE m.tenant_id = p_tenant_id AND m.post_id = v_id AND m.meta_key = 'thumbnail';

        IF COALESCE(p_thumbnail, '') <> '' THEN
            INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
            VALUES (p_tenant_id, v_id, 'thumbnail', p_thumbnail)
            ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
                SET meta_value = EXCLUDED.meta_value;
        END IF;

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

REVOKE ALL ON FUNCTION public.content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text, jsonb, text) TO service_role;
