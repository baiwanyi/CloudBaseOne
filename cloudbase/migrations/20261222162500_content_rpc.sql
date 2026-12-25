-- 0006+0007+0008：内容域 RPC（公开/管理/媒体/菜单）
CREATE OR REPLACE FUNCTION public.content_public_list(p_tenant_id text, p_post_type text, p_limit integer, p_offset integer) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY item->>'publishedAt' DESC), '[]'::jsonb) FROM (
        SELECT jsonb_build_object('id', p.id, 'slug', p.slug, 'title', p.title, 'excerpt', p.excerpt, 'publishedAt', to_char(p.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) AS item
        FROM cms.posts AS p WHERE p.tenant_id = p_tenant_id AND p.post_type = p_post_type AND p.status = 'published' AND p.visibility = 'public'
        ORDER BY p.published_at DESC, p.id DESC LIMIT LEAST(GREATEST(p_limit, 1), 100) OFFSET GREATEST(p_offset, 0)
    ) AS listed
$$;
CREATE OR REPLACE FUNCTION public.content_public_detail(p_tenant_id text, p_post_type text, p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    SELECT COALESCE((SELECT jsonb_build_object('id', p.id, 'slug', p.slug, 'title', p.title, 'content', p.content, 'excerpt', p.excerpt, 'publishedAt', to_char(p.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
        FROM cms.posts AS p WHERE p.tenant_id = p_tenant_id AND p.post_type = p_post_type AND p.slug = p_slug AND p.status = 'published' AND p.visibility = 'public' LIMIT 1), 'null'::jsonb)
$$;
CREATE OR REPLACE FUNCTION public.content_admin_list(p_tenant_id text, p_post_type text, p_status text, p_limit integer, p_offset integer) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY item->>'updatedAt' DESC), '[]'::jsonb) FROM (
        SELECT jsonb_build_object('id', p.id, 'slug', p.slug, 'title', p.title, 'excerpt', p.excerpt, 'status', p.status, 'visibility', p.visibility, 'updatedAt', to_char(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) AS item
        FROM cms.posts AS p WHERE p.tenant_id = p_tenant_id AND p.post_type = p_post_type AND (p_status = '' OR p.status = p_status)
        ORDER BY p.updated_at DESC, p.id DESC LIMIT LEAST(GREATEST(p_limit, 1), 100) OFFSET GREATEST(p_offset, 0)
    ) AS listed
$$;
CREATE OR REPLACE FUNCTION public.content_admin_get(p_tenant_id text, p_post_id bigint) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    SELECT COALESCE((SELECT jsonb_build_object('id', p.id, 'slug', p.slug, 'title', p.title, 'content', p.content, 'excerpt', p.excerpt, 'status', p.status, 'visibility', p.visibility,
        'meta', COALESCE((SELECT jsonb_object_agg(m.meta_key, m.meta_value) FROM cms.postmeta AS m WHERE m.tenant_id = p.tenant_id AND m.post_id = p.id), '{}'::jsonb))
        FROM cms.posts AS p WHERE p.tenant_id = p_tenant_id AND p.id = p_post_id LIMIT 1), 'null'::jsonb)
$$;
CREATE OR REPLACE FUNCTION public.content_admin_upsert(p_tenant_id text, p_post_id bigint, p_post_type text, p_slug text, p_title text, p_content text, p_excerpt text, p_status text, p_visibility text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
DECLARE v_id bigint;
BEGIN
    IF p_post_id > 0 THEN
        UPDATE cms.posts AS p SET slug = p_slug, title = p_title, content = p_content, excerpt = p_excerpt, status = p_status, visibility = p_visibility,
            published_at = CASE WHEN p_status = 'published' AND p.published_at IS NULL THEN NOW() ELSE p.published_at END, updated_at = NOW()
        WHERE p.tenant_id = p_tenant_id AND p.id = p_post_id RETURNING p.id INTO v_id;
    ELSE
        INSERT INTO cms.posts (tenant_id, post_type, slug, title, content, excerpt, status, visibility, published_at)
        VALUES (p_tenant_id, p_post_type, p_slug, p_title, p_content, p_excerpt, p_status, p_visibility, CASE WHEN p_status = 'published' THEN NOW() ELSE NULL END) RETURNING id INTO v_id;
    END IF;
    RETURN jsonb_build_object('id', v_id);
END $$;
CREATE OR REPLACE FUNCTION public.content_admin_delete(p_tenant_id text, p_post_id bigint) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    WITH removed AS (DELETE FROM cms.posts WHERE tenant_id = p_tenant_id AND id = p_post_id RETURNING id)
    SELECT jsonb_build_object('id', id) FROM removed
$$;
CREATE OR REPLACE FUNCTION public.content_admin_publish(p_tenant_id text, p_post_id bigint, p_status text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    WITH updated AS (UPDATE cms.posts SET status = p_status, published_at = CASE WHEN p_status = 'published' AND published_at IS NULL THEN NOW() ELSE published_at END, updated_at = NOW()
        WHERE tenant_id = p_tenant_id AND id = p_post_id RETURNING id)
    SELECT jsonb_build_object('id', id) FROM updated
$$;
CREATE OR REPLACE FUNCTION public.content_term_list(p_tenant_id text, p_taxonomy text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY item->>'name'), '[]'::jsonb) FROM (
        SELECT jsonb_build_object('id', tt.id, 'termId', tt.term_id, 'name', t.name, 'slug', t.slug, 'parentId', tt.parent_id, 'count', tt.count) AS item
        FROM cms.term_taxonomy AS tt JOIN cms.terms AS t ON t.id = tt.term_id AND t.tenant_id = tt.tenant_id
        WHERE tt.tenant_id = p_tenant_id AND tt.taxonomy = p_taxonomy
    ) AS listed
$$;
CREATE OR REPLACE FUNCTION public.content_term_public_list(p_tenant_id text, p_taxonomy text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY item->>'name'), '[]'::jsonb) FROM (
        SELECT jsonb_build_object('id', tt.id, 'name', t.name, 'slug', t.slug, 'count', tt.count) AS item
        FROM cms.term_taxonomy AS tt JOIN cms.terms AS t ON t.id = tt.term_id AND t.tenant_id = tt.tenant_id
        WHERE tt.tenant_id = p_tenant_id AND tt.taxonomy = p_taxonomy AND tt.count > 0
    ) AS listed
$$;
CREATE OR REPLACE FUNCTION public.content_media_list(p_tenant_id text, p_limit integer, p_offset integer, p_mime_type text DEFAULT '') RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY item->>'createdAt' DESC), '[]'::jsonb) FROM (
        SELECT jsonb_build_object('id', u.id, 'fileKey', u.file_key, 'url', u.url, 'mimeType', u.mime_type, 'sizeBytes', u.size_bytes, 'width', u.width, 'height', u.height, 'title', u.title, 'createdAt', to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) AS item
        FROM cms.uploads AS u WHERE u.tenant_id = p_tenant_id AND (p_mime_type = '' OR u.mime_type LIKE p_mime_type || '%')
        ORDER BY u.created_at DESC, u.id DESC LIMIT LEAST(GREATEST(p_limit, 1), 100) OFFSET GREATEST(p_offset, 0)
    ) AS listed
$$;
CREATE OR REPLACE FUNCTION public.content_media_get(p_tenant_id text, p_upload_id bigint) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    SELECT COALESCE((SELECT jsonb_build_object('id', u.id, 'fileKey', u.file_key, 'url', u.url, 'mimeType', u.mime_type, 'sizeBytes', u.size_bytes, 'width', u.width, 'height', u.height, 'title', u.title, 'createdAt', to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
        FROM cms.uploads AS u WHERE u.tenant_id = p_tenant_id AND u.id = p_upload_id LIMIT 1), 'null'::jsonb)
$$;
CREATE OR REPLACE FUNCTION public.content_media_register(p_tenant_id text, p_file_key text, p_url text, p_mime_type text, p_size_bytes bigint, p_width integer, p_height integer, p_title text, p_uploaded_by text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
DECLARE v_id bigint;
BEGIN
    INSERT INTO cms.uploads (tenant_id, file_key, url, mime_type, size_bytes, width, height, title, uploaded_by)
    VALUES (p_tenant_id, p_file_key, p_url, p_mime_type, p_size_bytes, p_width, p_height, p_title, NULLIF(p_uploaded_by, ''))
    ON CONFLICT (tenant_id, file_key) DO UPDATE SET url = EXCLUDED.url, mime_type = EXCLUDED.mime_type, size_bytes = EXCLUDED.size_bytes, width = EXCLUDED.width, height = EXCLUDED.height, title = EXCLUDED.title, uploaded_by = EXCLUDED.uploaded_by RETURNING id INTO v_id;
    RETURN jsonb_build_object('id', v_id);
END $$;
CREATE OR REPLACE FUNCTION public.content_media_update(p_tenant_id text, p_upload_id bigint, p_title text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    WITH updated AS (UPDATE cms.uploads SET title = p_title WHERE tenant_id = p_tenant_id AND id = p_upload_id RETURNING id)
    SELECT jsonb_build_object('id', id) FROM updated
$$;
CREATE OR REPLACE FUNCTION public.content_media_delete(p_tenant_id text, p_upload_id bigint) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    WITH removed AS (DELETE FROM cms.uploads WHERE tenant_id = p_tenant_id AND id = p_upload_id RETURNING id, file_key)
    SELECT jsonb_build_object('id', id, 'fileKey', file_key) FROM removed
$$;
CREATE OR REPLACE FUNCTION public._menu_rows(p_tenant_id text, p_published_only boolean) RETURNS TABLE (id bigint, title text, path text, permission text, icon text, group_key text, group_title text, group_order integer, menu_order integer, parent_id bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    SELECT p.id, p.title, p.slug,
        COALESCE(MAX(CASE WHEN m.meta_key = 'permission' THEN m.meta_value END), '') AS permission,
        COALESCE(MAX(CASE WHEN m.meta_key = 'icon' THEN m.meta_value END), '') AS icon,
        COALESCE(MAX(CASE WHEN m.meta_key = 'groupKey' THEN m.meta_value END), 'default') AS group_key,
        COALESCE(MAX(CASE WHEN m.meta_key = 'groupTitle' THEN m.meta_value END), '常用') AS group_title,
        CASE WHEN MAX(CASE WHEN m.meta_key = 'groupOrder' THEN m.meta_value END) ~ '^-?[0-9]+$' THEN MAX(CASE WHEN m.meta_key = 'groupOrder' THEN m.meta_value END)::integer ELSE 0 END AS group_order,
        CASE WHEN MAX(CASE WHEN m.meta_key = 'order' THEN m.meta_value END) ~ '^-?[0-9]+$' THEN MAX(CASE WHEN m.meta_key = 'order' THEN m.meta_value END)::integer ELSE 0 END AS menu_order,
        p.parent_id
    FROM cms.posts AS p LEFT JOIN cms.postmeta AS m ON m.tenant_id = p.tenant_id AND m.post_id = p.id
    WHERE p.tenant_id = p_tenant_id AND p.post_type = 'menu' AND (NOT p_published_only OR (p.status = 'published' AND p.visibility = 'public'))
    GROUP BY p.id, p.title, p.slug, p.parent_id
$$;
CREATE OR REPLACE FUNCTION public.content_menu_public_list(p_tenant_id text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY group_order, menu_order, title), '[]'::jsonb) FROM (
        SELECT jsonb_build_object('id', id, 'title', title, 'path', path, 'permission', permission, 'icon', icon, 'groupKey', group_key, 'groupTitle', group_title, 'groupOrder', group_order, 'order', menu_order, 'parentId', parent_id) AS item, group_order, menu_order, title
        FROM public._menu_rows(p_tenant_id, true)
    ) AS listed
$$;
CREATE OR REPLACE FUNCTION public.content_menu_admin_list(p_tenant_id text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY group_order, menu_order, title), '[]'::jsonb) FROM (
        SELECT jsonb_build_object('id', id, 'title', title, 'path', path, 'permission', permission, 'icon', icon, 'groupKey', group_key, 'groupTitle', group_title, 'groupOrder', group_order, 'order', menu_order, 'parentId', parent_id) AS item, group_order, menu_order, title
        FROM public._menu_rows(p_tenant_id, false)
    ) AS listed
$$;
CREATE OR REPLACE FUNCTION public.content_menu_upsert(p_tenant_id text, p_menu_id bigint, p_path text, p_title text, p_permission text, p_icon text, p_group_key text, p_group_title text, p_group_order integer, p_menu_order integer, p_parent_id bigint) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
DECLARE v_id bigint;
BEGIN
    IF p_menu_id > 0 THEN
        UPDATE cms.posts AS p SET slug = p_path, title = p_title, parent_id = p_parent_id, status = 'published', visibility = 'public', published_at = COALESCE(p.published_at, NOW()), updated_at = NOW()
        WHERE p.tenant_id = p_tenant_id AND p.id = p_menu_id AND p.post_type = 'menu' RETURNING p.id INTO v_id;
    ELSE
        INSERT INTO cms.posts (tenant_id, post_type, slug, title, status, visibility, parent_id, published_at)
        VALUES (p_tenant_id, 'menu', p_path, p_title, 'published', 'public', p_parent_id, NOW()) RETURNING id INTO v_id;
    END IF;
    IF v_id IS NULL THEN RETURN 'null'::jsonb; END IF;
    INSERT INTO cms.postmeta (tenant_id, post_id, meta_key, meta_value)
    VALUES (p_tenant_id, v_id, 'permission', COALESCE(p_permission, '')), (p_tenant_id, v_id, 'icon', COALESCE(p_icon, '')), (p_tenant_id, v_id, 'groupKey', p_group_key), (p_tenant_id, v_id, 'groupTitle', p_group_title), (p_tenant_id, v_id, 'groupOrder', p_group_order::text), (p_tenant_id, v_id, 'order', p_menu_order::text)
    ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE SET meta_value = EXCLUDED.meta_value;
    RETURN jsonb_build_object('id', v_id);
END $$;
CREATE OR REPLACE FUNCTION public.content_menu_delete(p_tenant_id text, p_menu_id bigint) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, cms AS $$
    WITH removed AS (DELETE FROM cms.posts WHERE tenant_id = p_tenant_id AND id = p_menu_id AND post_type = 'menu' RETURNING id)
    SELECT jsonb_build_object('id', id) FROM removed
$$;
REVOKE ALL ON FUNCTION public.content_public_list(text, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_public_detail(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_list(text, text, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_get(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_upsert(text, bigint, text, text, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_delete(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_publish(text, bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_term_list(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_term_public_list(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_list(text, integer, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_get(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_register(text, text, text, text, bigint, integer, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_update(text, bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_delete(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._menu_rows(text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_public_list(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_admin_list(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_upsert(text, bigint, text, text, text, text, text, text, integer, integer, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_delete(text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.content_public_list(text, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_public_detail(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_list(text, text, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_get(text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_upsert(text, bigint, text, text, text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_delete(text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_publish(text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_term_list(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_term_public_list(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_list(text, integer, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_get(text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_register(text, text, text, text, bigint, integer, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_update(text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_delete(text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public._menu_rows(text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_public_list(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_admin_list(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_upsert(text, bigint, text, text, text, text, text, text, integer, integer, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_delete(text, bigint) TO service_role;