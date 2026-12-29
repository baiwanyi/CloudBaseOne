-- ============================================================================
-- 0157_carousel_rpc：登录轮播（客户故事文章）读取与展示元数据 RPC。
-- 复用约定：轮播内容复用 cbos.posts(post_type='post') + category 分类(slug='story')，
--           展示字段复用 cbos.postmeta，文件引用复用 cbos.file_relation(ref_type='story_carousel')。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；
--       公开列表仅返回已发布公开文章及字段白名单；元数据写入校验分类归属与链接协议。
-- 幂等：CREATE OR REPLACE、INSERT ... ON CONFLICT DO NOTHING，可重复执行。
-- ============================================================================

CREATE OR REPLACE FUNCTION public._carousel_rows(
    p_tenant_id bigint,
    p_category_slug text,
    p_published_only boolean
)
RETURNS TABLE (
    id bigint,
    public_id text,
    title text,
    excerpt text,
    status text,
    published_at text,
    image_url text,
    image_file_id bigint,
    link_url text,
    link_label text,
    badge text,
    emphasis_text text,
    author_name text,
    author_avatar_url text,
    sort_order integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT
        p.id,
        p.public_id,
        p.title,
        p.excerpt,
        p.status,
        to_char(p.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        COALESCE(MAX(CASE WHEN m.meta_key = 'imageUrl' THEN m.meta_value END), ''),
        CASE
            WHEN MAX(CASE WHEN m.meta_key = 'imageFileId' THEN m.meta_value END) ~ '^[0-9]+$'
            THEN MAX(CASE WHEN m.meta_key = 'imageFileId' THEN m.meta_value END)::bigint
            ELSE NULL
        END,
        COALESCE(MAX(CASE WHEN m.meta_key = 'linkUrl' THEN m.meta_value END), ''),
        COALESCE(MAX(CASE WHEN m.meta_key = 'linkLabel' THEN m.meta_value END), ''),
        COALESCE(MAX(CASE WHEN m.meta_key = 'badge' THEN m.meta_value END), ''),
        COALESCE(MAX(CASE WHEN m.meta_key = 'emphasisText' THEN m.meta_value END), ''),
        COALESCE(MAX(CASE WHEN m.meta_key = 'authorName' THEN m.meta_value END), ''),
        COALESCE(MAX(CASE WHEN m.meta_key = 'authorAvatarUrl' THEN m.meta_value END), ''),
        CASE
            WHEN MAX(CASE WHEN m.meta_key = 'sortOrder' THEN m.meta_value END) ~ '^-?[0-9]+$'
            THEN MAX(CASE WHEN m.meta_key = 'sortOrder' THEN m.meta_value END)::integer
            ELSE 0
        END
    FROM cbos.posts AS p
    JOIN cbos.term_relationships AS tr
        ON tr.tenant_id = p.tenant_id AND tr.post_id = p.id
    JOIN cbos.term_taxonomy AS tt
        ON tt.tenant_id = tr.tenant_id AND tt.id = tr.term_taxonomy_id AND tt.taxonomy = 'category'
    JOIN cbos.terms AS t
        ON t.tenant_id = tt.tenant_id AND t.id = tt.term_id AND t.slug = p_category_slug
    LEFT JOIN cbos.postmeta AS m
        ON m.tenant_id = p.tenant_id AND m.post_id = p.id
    WHERE p.tenant_id = p_tenant_id
      AND p.post_type = 'post'
      AND (NOT p_published_only OR (p.status = 'published' AND p.visibility = 'public'))
    GROUP BY p.id, p.public_id, p.title, p.excerpt, p.status, p.published_at
$$;

-- 公开列表：按客户故事分类读取已发布文章与轮播展示字段，按 sortOrder 升序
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
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', r.id,
            'publicId', r.public_id,
            'title', r.title,
            'description', r.excerpt,
            'publishedAt', r.published_at,
            'imageUrl', r.image_url,
            'linkUrl', r.link_url,
            'linkLabel', r.link_label,
            'badge', r.badge,
            'emphasisText', r.emphasis_text,
            'authorName', r.author_name,
            'authorAvatarUrl', r.author_avatar_url
        ) ORDER BY r.sort_order, r.id
    ), '[]'::jsonb)
    FROM (
        SELECT * FROM public._carousel_rows(p_tenant_id, p_category_slug, true)
        ORDER BY sort_order, id
        LIMIT 20
    ) AS r;
$$;

-- 管理列表：含草稿，返回状态与排序值供后台管理
CREATE OR REPLACE FUNCTION public.carousel_admin_list(
    p_tenant_id bigint,
    p_category_slug text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', r.id,
            'publicId', r.public_id,
            'title', r.title,
            'description', r.excerpt,
            'status', r.status,
            'publishedAt', r.published_at,
            'imageUrl', r.image_url,
            'imageFileId', r.image_file_id,
            'linkUrl', r.link_url,
            'linkLabel', r.link_label,
            'badge', r.badge,
            'emphasisText', r.emphasis_text,
            'authorName', r.author_name,
            'authorAvatarUrl', r.author_avatar_url,
            'sortOrder', r.sort_order
        ) ORDER BY r.sort_order, r.id
    ), '[]'::jsonb)
    FROM public._carousel_rows(p_tenant_id, p_category_slug, false) AS r;
$$;

-- 展示元数据写入：仅允许白名单键，校验分类归属、图片与链接地址，并同步文件引用
CREATE OR REPLACE FUNCTION public.carousel_meta_upsert(
    p_tenant_id bigint,
    p_post_id bigint,
    p_category_slug text,
    p_meta jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_meta jsonb := COALESCE(p_meta, '{}'::jsonb);
    v_image_url text := btrim(COALESCE(v_meta->>'imageUrl', ''));
    v_image_file_id bigint := NULLIF(v_meta->>'imageFileId', '')::bigint;
    v_link_url text := btrim(COALESCE(v_meta->>'linkUrl', ''));
    v_key text;
    v_value text;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM cbos.posts AS p
        JOIN cbos.term_relationships AS tr
            ON tr.tenant_id = p.tenant_id AND tr.post_id = p.id
        JOIN cbos.term_taxonomy AS tt
            ON tt.tenant_id = tr.tenant_id AND tt.id = tr.term_taxonomy_id AND tt.taxonomy = 'category'
        JOIN cbos.terms AS t
            ON t.tenant_id = tt.tenant_id AND t.id = tt.term_id AND t.slug = p_category_slug
        WHERE p.tenant_id = p_tenant_id AND p.id = p_post_id AND p.post_type = 'post'
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'POST_NOT_IN_CATEGORY', 'message', '文章不属于指定分类');
    END IF;

    IF v_image_url NOT LIKE 'https://%' AND v_image_url NOT LIKE 'http://%' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_IMAGE_URL', 'message', '轮播图片地址必须为 http/https');
    END IF;
    IF v_link_url <> '' AND v_link_url NOT LIKE 'https://%' AND v_link_url NOT LIKE 'http://%'
       AND NOT (v_link_url LIKE '/%' AND v_link_url NOT LIKE '//%') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_LINK_URL', 'message', '跳转链接仅支持站内路径或 http/https');
    END IF;
    IF v_image_file_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM cbos.file AS f WHERE f.tenant_id = p_tenant_id AND f.id = v_image_file_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FILE_NOT_FOUND', 'message', '图片文件不存在');
    END IF;

    DELETE FROM cbos.file_relation AS r
    USING cbos.postmeta AS m
    WHERE r.tenant_id = p_tenant_id
      AND r.ref_type = 'story_carousel'
      AND r.ref_id = p_post_id
      AND r.ref_field = 'imageFileId'
      AND m.tenant_id = p_tenant_id
      AND m.post_id = p_post_id
      AND m.meta_key = 'imageFileId'
      AND m.meta_value ~ '^[0-9]+$'
      AND r.file_id = m.meta_value::bigint;

    FOREACH v_key IN ARRAY ARRAY[
        'imageUrl', 'imageFileId', 'linkUrl', 'linkLabel',
        'badge', 'emphasisText', 'authorName', 'authorAvatarUrl', 'sortOrder'
    ] LOOP
        v_value := btrim(COALESCE(v_meta->>v_key, ''));
        IF v_key = 'sortOrder' AND v_value <> '' AND v_value !~ '^-?[0-9]+$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_SORT_ORDER', 'message', '排序值必须为整数');
        END IF;
        IF v_value = '' THEN
            DELETE FROM cbos.postmeta AS m
            WHERE m.tenant_id = p_tenant_id AND m.post_id = p_post_id AND m.meta_key = v_key;
        ELSE
            INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
            VALUES (p_tenant_id, p_post_id, v_key, LEFT(v_value, 1024))
            ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
                SET meta_value = EXCLUDED.meta_value;
        END IF;
    END LOOP;

    IF v_image_file_id IS NOT NULL THEN
        INSERT INTO cbos.file_relation (tenant_id, file_id, ref_type, ref_id, ref_field)
        VALUES (p_tenant_id, v_image_file_id, 'story_carousel', p_post_id, 'imageFileId')
        ON CONFLICT (tenant_id, file_id, ref_type, ref_id, ref_field) DO NOTHING;
    END IF;

    RETURN jsonb_build_object('ok', true, 'id', p_post_id);
END;
$$;

-- 批量重排：要求提交完整 ID 集合，单事务按数组顺序写 sortOrder
CREATE OR REPLACE FUNCTION public.carousel_reorder(
    p_tenant_id bigint,
    p_category_slug text,
    p_ids jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_ids bigint[];
    v_existing bigint[];
    v_id bigint;
    v_index integer := 0;
BEGIN
    IF jsonb_typeof(p_ids) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_IDS', 'message', '排序 ID 必须为数组');
    END IF;
    SELECT COALESCE(array_agg(value::bigint ORDER BY ord), '{}'::bigint[])
    INTO v_ids
    FROM jsonb_array_elements_text(p_ids) WITH ORDINALITY AS t(value, ord);

    SELECT COALESCE(array_agg(p.id ORDER BY p.id), '{}'::bigint[])
    INTO v_existing
    FROM cbos.posts AS p
    JOIN cbos.term_relationships AS tr
        ON tr.tenant_id = p.tenant_id AND tr.post_id = p.id
    JOIN cbos.term_taxonomy AS tt
        ON tt.tenant_id = tr.tenant_id AND tt.id = tr.term_taxonomy_id AND tt.taxonomy = 'category'
    JOIN cbos.terms AS t
        ON t.tenant_id = tt.tenant_id AND t.id = tt.term_id AND t.slug = p_category_slug
    WHERE p.tenant_id = p_tenant_id AND p.post_type = 'post';

    IF COALESCE((SELECT array_agg(x ORDER BY x) FROM unnest(v_ids) AS x), '{}'::bigint[])
       IS DISTINCT FROM v_existing THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ID_SET_MISMATCH', 'message', '排序 ID 与分类文章集合不一致');
    END IF;

    FOREACH v_id IN ARRAY v_ids LOOP
        v_index := v_index + 1;
        INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
        VALUES (p_tenant_id, v_id, 'sortOrder', ((v_index * 10)::text))
        ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
            SET meta_value = EXCLUDED.meta_value;
    END LOOP;

    RETURN jsonb_build_object('ok', true, 'ids', to_jsonb(v_ids));
END;
$$;

-- 文章删除：同步清理轮播图片引用，避免 cbos.file_relation 残留幽灵引用
CREATE OR REPLACE FUNCTION public.content_admin_delete(p_tenant_id bigint, p_post_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    DELETE FROM cbos.file_relation
    WHERE tenant_id = p_tenant_id
      AND ref_type = 'story_carousel'
      AND ref_id = p_post_id
      AND ref_field = 'imageFileId';
    DELETE FROM cbos.posts WHERE tenant_id = p_tenant_id AND id = p_post_id;
    RETURN jsonb_build_object('id', p_post_id);
END;
$$;

REVOKE ALL ON FUNCTION public._carousel_rows (bigint, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.carousel_public_list (bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.carousel_admin_list (bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.carousel_meta_upsert (bigint, bigint, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.carousel_reorder (bigint, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._carousel_rows (bigint, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.carousel_public_list (bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.carousel_admin_list (bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.carousel_meta_upsert (bigint, bigint, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.carousel_reorder (bigint, text, jsonb) TO service_role;

INSERT INTO cbos.file_module (tenant_id, module_key, label, sort_order, status, max_bytes, policy, source, version)
VALUES (
    1, 'story', '客户故事配图', 5, 1, 2097152,
    '{"allowedMimes": ["image/jpeg", "image/png", "image/gif", "image/bmp", "image/webp"], "allowedExtensions": ["jpg", "jpeg", "png", "gif", "bmp", "webp"]}'::jsonb,
    'base', 1
)
ON CONFLICT (tenant_id, module_key) DO NOTHING;
