-- ============================================================================
-- 0013_static_sites_rpc：静态站点域参数化 RPC
--
-- 复用约定：与 content/product 同构，经 CloudBaseApp RDB 调用 public 下 SECURITY DEFINER 函数；
-- 写函数统一返回 {ok:true,data}|{ok:false,code,message}，读函数直接返回 jsonb。
-- 关键约束：全部参数化，不拼接 SQL；租户由 p_tenant_id 强制限定，不信任客户端 tenantId。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.site_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', s.id, 'slug', s.slug, 'name', s.name, 'description', s.description,
        'status', s.status, 'bucket', s.bucket, 'privateBucket', s.private_bucket,
        'domain', s.domain, 'domainStatus', s.domain_status, 'cdnDomain', s.cdn_domain,
        'settings', s.settings, 'activeTemplateId', s.active_template_id,
        'currentBuildId', s.current_build_id,
        'createdAt', to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY s.id), '[]'::jsonb)
    FROM cbos.static_sites AS s
    WHERE s.tenant_id = p_tenant_id AND s.status = 'active'
$$;

CREATE OR REPLACE FUNCTION public.site_get(p_tenant_id bigint, p_id bigint, p_slug text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', s.id, 'slug', s.slug, 'name', s.name, 'description', s.description,
        'status', s.status, 'bucket', s.bucket, 'privateBucket', s.private_bucket,
        'domain', s.domain, 'domainStatus', s.domain_status, 'cdnDomain', s.cdn_domain,
        'settings', s.settings, 'activeTemplateId', s.active_template_id,
        'currentBuildId', s.current_build_id,
        'createdAt', to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )
    FROM cbos.static_sites AS s
    WHERE s.tenant_id = p_tenant_id AND s.status = 'active'
      AND (p_id IS NULL OR s.id = p_id)
      AND (p_slug IS NULL OR s.slug = p_slug)
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.site_upsert(p_tenant_id bigint, p_payload jsonb, p_operator text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id        BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_slug      TEXT := COALESCE(p_payload->>'slug', '');
    v_name      TEXT := COALESCE(p_payload->>'name', '');
    v_bucket    TEXT := COALESCE(p_payload->>'bucket', '');
    v_private   TEXT := COALESCE(p_payload->>'privateBucket', '');
    v_new_id    BIGINT;
BEGIN
    IF v_id > 0 THEN
        UPDATE cbos.static_sites AS s
        SET name = CASE WHEN p_payload ? 'name' THEN v_name ELSE s.name END,
            description = CASE WHEN p_payload ? 'description' THEN p_payload->>'description' ELSE s.description END,
            domain = CASE WHEN p_payload ? 'domain' THEN NULLIF(p_payload->>'domain', '') ELSE s.domain END,
            domain_status = CASE WHEN p_payload ? 'domainStatus' THEN p_payload->>'domainStatus' ELSE s.domain_status END,
            cdn_domain = CASE WHEN p_payload ? 'cdnDomain' THEN NULLIF(p_payload->>'cdnDomain', '') ELSE s.cdn_domain END,
            settings = CASE WHEN p_payload ? 'settings'
                            THEN s.settings || COALESCE(p_payload->'settings', '{}'::jsonb)
                            ELSE s.settings END,
            updated_at = NOW()
        WHERE s.id = v_id AND s.tenant_id = p_tenant_id AND s.status = 'active'
        RETURNING s.id INTO v_new_id;
        IF v_new_id IS NULL THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '站点不存在');
        END IF;
    ELSE
        IF v_slug !~ '^[a-z][a-z0-9-]{1,30}$' OR v_name = '' OR v_bucket = '' OR v_private = '' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '站点标识、名称或存储桶不合法');
        END IF;
        IF EXISTS (SELECT 1 FROM cbos.static_sites AS s WHERE s.tenant_id = p_tenant_id AND s.slug = v_slug) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '站点标识已存在');
        END IF;
        INSERT INTO cbos.static_sites
            (tenant_id, slug, name, description, bucket, private_bucket,
             domain, domain_status, cdn_domain, settings, created_by)
        VALUES
            (p_tenant_id, v_slug, v_name, p_payload->>'description', v_bucket, v_private,
             NULLIF(p_payload->>'domain', ''), 'pending', NULLIF(p_payload->>'cdnDomain', ''),
             COALESCE(p_payload->'settings', '{}'::jsonb), COALESCE(NULLIF(p_operator, ''), 'system'))
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.site_delete(p_tenant_id bigint, p_id bigint, p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_row RECORD;
BEGIN
    SELECT * INTO v_row FROM cbos.static_sites AS s
    WHERE s.tenant_id = p_tenant_id AND s.id = p_id AND s.slug = p_slug AND s.status = 'active'
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '站点不存在或确认标识不匹配');
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.static_site_builds AS b
        WHERE b.site_id = p_id AND b.status IN ('generating', 'previewed', 'publishing')
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '站点存在进行中的生成或发布');
    END IF;
    UPDATE cbos.static_sites
    SET status = 'deleted', deleted_at = NOW(), updated_at = NOW()
    WHERE id = p_id AND tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', p_id, 'bucket', v_row.bucket, 'privateBucket', v_row.private_bucket
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.site_template_list(p_tenant_id bigint, p_site_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', t.id, 'siteId', t.site_id, 'name', t.name, 'version', t.version,
        'packageKey', t.package_key, 'checksum', t.checksum, 'manifest', t.manifest,
        'publishedPrefix', t.published_prefix, 'publishedFiles', t.published_files,
        'status', t.status,
        'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'activatedAt', CASE WHEN t.activated_at IS NULL THEN NULL
                            ELSE to_char(t.activated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END
    ) ORDER BY t.id DESC), '[]'::jsonb)
    FROM cbos.static_site_templates AS t
    WHERE t.tenant_id = p_tenant_id AND t.site_id = p_site_id AND t.status <> 'deleted'
$$;

CREATE OR REPLACE FUNCTION public.site_template_get(p_tenant_id bigint, p_template_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', t.id, 'siteId', t.site_id, 'name', t.name, 'version', t.version,
        'packageKey', t.package_key, 'checksum', t.checksum, 'manifest', t.manifest,
        'publishedPrefix', t.published_prefix, 'publishedFiles', t.published_files,
        'status', t.status,
        'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'activatedAt', CASE WHEN t.activated_at IS NULL THEN NULL
                            ELSE to_char(t.activated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END
    )
    FROM cbos.static_site_templates AS t
    WHERE t.tenant_id = p_tenant_id AND t.id = p_template_id AND t.status <> 'deleted'
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.site_template_upsert(p_tenant_id bigint, p_payload jsonb, p_operator text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_site_id   BIGINT := COALESCE(NULLIF(p_payload->>'siteId', '')::bigint, 0);
    v_id        BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_action    TEXT := COALESCE(p_payload->>'action', 'create');
    v_prefix    TEXT;
    v_files     JSONB;
    v_row       RECORD;
BEGIN
    IF v_action = 'activate' THEN
        SELECT * INTO v_row FROM cbos.static_site_templates AS t
        WHERE t.id = v_id AND t.site_id = v_site_id AND t.tenant_id = p_tenant_id AND t.status <> 'deleted'
        FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '模板版本不存在');
        END IF;
        v_prefix := 'theme/' || v_id::text || '/';
        v_files := COALESCE(p_payload->'publishedFiles', '[]'::jsonb);
        UPDATE cbos.static_site_templates
        SET status = 'superseded'
        WHERE tenant_id = p_tenant_id AND site_id = v_site_id AND status = 'active' AND id <> v_id;
        UPDATE cbos.static_site_templates
        SET status = 'active', published_prefix = v_prefix, published_files = v_files,
            activated_at = NOW()
        WHERE id = v_id AND tenant_id = p_tenant_id;
        UPDATE cbos.static_sites
        SET active_template_id = v_id, updated_at = NOW()
        WHERE id = v_site_id AND tenant_id = p_tenant_id;
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'publishedPrefix', v_prefix));
    END IF;
    IF v_site_id <= 0 OR COALESCE(p_payload->>'name', '') = ''
       OR COALESCE(p_payload->>'version', '') = '' OR COALESCE(p_payload->>'packageKey', '') = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模板信息不完整');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM cbos.static_sites AS s
                   WHERE s.id = v_site_id AND s.tenant_id = p_tenant_id AND s.status = 'active') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '站点不存在');
    END IF;
    INSERT INTO cbos.static_site_templates
        (tenant_id, site_id, name, version, package_key, checksum, manifest, status, created_by)
    VALUES
        (p_tenant_id, v_site_id, p_payload->>'name', p_payload->>'version',
         p_payload->>'packageKey', COALESCE(p_payload->>'checksum', ''),
         COALESCE(p_payload->'manifest', '{}'::jsonb), 'inactive',
         COALESCE(NULLIF(p_operator, ''), 'system'))
    ON CONFLICT (site_id, name, version) DO UPDATE
        SET package_key = EXCLUDED.package_key, checksum = EXCLUDED.checksum,
            manifest = EXCLUDED.manifest, status = 'inactive', created_by = EXCLUDED.created_by,
            created_at = NOW()
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.site_template_delete(p_tenant_id bigint, p_template_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_row RECORD;
BEGIN
    SELECT * INTO v_row FROM cbos.static_site_templates AS t
    WHERE t.id = p_template_id AND t.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '模板版本不存在');
    END IF;
    IF v_row.status = 'active' OR EXISTS (
        SELECT 1 FROM cbos.static_site_builds AS b
        WHERE b.template_id = p_template_id AND b.tenant_id = p_tenant_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '模板仍在使用或被历史生成引用');
    END IF;
    UPDATE cbos.static_site_templates SET status = 'deleted' WHERE id = p_template_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', p_template_id, 'publishedPrefix', v_row.published_prefix, 'publishedFiles', v_row.published_files
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.site_content_list(p_tenant_id bigint, p_site_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', c.id, 'siteId', c.site_id, 'postId', c.post_id, 'publicId', c.public_id,
        'contentType', c.content_type, 'title', p.title, 'slug', p.slug,
        'mode', c.mode, 'status', c.status, 'path', c.path, 'objectKey', c.object_key,
        'renderedFiles', c.rendered_files, 'errorCode', c.error_code,
        'errorMessage', c.error_message,
        'renderedAt', CASE WHEN c.rendered_at IS NULL THEN NULL
                           ELSE to_char(c.rendered_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END,
        'updatedAt', to_char(c.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY c.id DESC), '[]'::jsonb)
    FROM cbos.static_site_contents AS c
    JOIN cbos.posts AS p ON p.id = c.post_id AND p.tenant_id = c.tenant_id
    WHERE c.tenant_id = p_tenant_id AND c.site_id = p_site_id
$$;

CREATE OR REPLACE FUNCTION public.site_content_get(p_tenant_id bigint, p_site_id bigint, p_public_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', c.id, 'siteId', c.site_id, 'postId', c.post_id, 'publicId', c.public_id,
        'contentType', c.content_type, 'title', p.title, 'slug', p.slug,
        'mode', c.mode, 'status', c.status, 'path', c.path, 'objectKey', c.object_key,
        'renderedHash', c.rendered_hash, 'renderedFiles', c.rendered_files,
        'sourcePackageKey', c.source_package_key, 'errorCode', c.error_code,
        'errorMessage', c.error_message
    )
    FROM cbos.static_site_contents AS c
    JOIN cbos.posts AS p ON p.id = c.post_id AND p.tenant_id = c.tenant_id
    WHERE c.tenant_id = p_tenant_id AND c.site_id = p_site_id AND c.public_id = p_public_id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.site_content_candidates(p_tenant_id bigint, p_site_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'postId', p.id, 'publicId', p.public_id, 'contentType', p.post_type,
        'title', p.title, 'slug', p.slug, 'status', p.status, 'visibility', p.visibility,
        'linked', EXISTS (
            SELECT 1 FROM cbos.static_site_contents AS c
            WHERE c.site_id = p_site_id AND c.post_id = p.id AND c.tenant_id = p_tenant_id
        )
    ) ORDER BY p.id DESC), '[]'::jsonb)
    FROM cbos.posts AS p
    WHERE p.tenant_id = p_tenant_id AND p.post_type IN ('post', 'page')
      AND p.status <> 'deleted'
$$;

CREATE OR REPLACE FUNCTION public.site_content_upsert(p_tenant_id bigint, p_payload jsonb, p_operator text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_site_id   BIGINT := COALESCE(NULLIF(p_payload->>'siteId', '')::bigint, 0);
    v_post_id   BIGINT := COALESCE(NULLIF(p_payload->>'postId', '')::bigint, 0);
    v_public_id TEXT := p_payload->>'publicId';
    v_path      TEXT := NULLIF(p_payload->>'path', '');
    v_id        BIGINT;
    v_conflict  BIGINT;
BEGIN
    IF p_payload->>'action' = 'link' THEN
        IF v_public_id IS NOT NULL AND v_post_id = 0 THEN
            SELECT id INTO v_post_id FROM cbos.posts
            WHERE tenant_id = p_tenant_id AND public_id = v_public_id LIMIT 1;
        END IF;
        IF v_post_id = 0 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '内容不存在');
        END IF;
        IF v_path IS NOT NULL THEN
            SELECT id INTO v_conflict FROM cbos.static_site_contents
            WHERE tenant_id = p_tenant_id AND site_id = v_site_id AND path = v_path LIMIT 1;
            IF v_conflict IS NOT NULL THEN
                RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '页面访问路径已被占用');
            END IF;
        END IF;
        INSERT INTO cbos.static_site_contents
            (tenant_id, site_id, post_id, public_id, content_type, mode, status, path, object_key)
        SELECT p_tenant_id, v_site_id, p.id, p.public_id, p.post_type, 'template', 'linked',
               v_path, NULLIF(p_payload->>'objectKey', '')
        FROM cbos.posts AS p
        WHERE p.id = v_post_id AND p.tenant_id = p_tenant_id
        ON CONFLICT (site_id, post_id) DO UPDATE
            SET status = 'linked', updated_at = NOW()
        RETURNING id INTO v_id;
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id));
    END IF;
    IF v_public_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '缺少内容公开标识');
    END IF;
    SELECT id INTO v_id FROM cbos.static_site_contents
    WHERE tenant_id = p_tenant_id AND site_id = v_site_id AND public_id = v_public_id FOR UPDATE;
    IF v_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '内容未关联到站点');
    END IF;
    IF v_path IS NOT NULL THEN
        SELECT id INTO v_conflict FROM cbos.static_site_contents
        WHERE tenant_id = p_tenant_id AND site_id = v_site_id AND path = v_path AND id <> v_id LIMIT 1;
        IF v_conflict IS NOT NULL THEN
            RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '页面访问路径已被占用');
        END IF;
    END IF;
    UPDATE cbos.static_site_contents AS c
    SET mode = CASE WHEN p_payload ? 'mode' THEN p_payload->>'mode' ELSE c.mode END,
        status = CASE WHEN p_payload ? 'status' THEN p_payload->>'status' ELSE c.status END,
        path = CASE WHEN p_payload ? 'path' THEN v_path ELSE c.path END,
        object_key = CASE WHEN p_payload ? 'objectKey' THEN NULLIF(p_payload->>'objectKey', '') ELSE c.object_key END,
        rendered_hash = CASE WHEN p_payload ? 'renderedHash' THEN p_payload->>'renderedHash' ELSE c.rendered_hash END,
        rendered_files = CASE WHEN p_payload ? 'renderedFiles'
                              THEN COALESCE(p_payload->'renderedFiles', '[]'::jsonb)
                              ELSE c.rendered_files END,
        source_package_key = CASE WHEN p_payload ? 'sourcePackageKey'
                                  THEN p_payload->>'sourcePackageKey' ELSE c.source_package_key END,
        error_code = CASE WHEN p_payload ? 'errorCode' THEN p_payload->>'errorCode' ELSE NULL END,
        error_message = CASE WHEN p_payload ? 'errorMessage' THEN p_payload->>'errorMessage' ELSE NULL END,
        rendered_by = CASE WHEN p_payload ? 'rendered' AND COALESCE(NULLIF(p_operator, ''), '') <> ''
                           THEN p_operator ELSE c.rendered_by END,
        rendered_at = CASE WHEN p_payload ? 'rendered' THEN NOW() ELSE c.rendered_at END,
        updated_at = NOW()
    WHERE c.id = v_id AND c.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.site_content_delete(p_tenant_id bigint, p_site_id bigint, p_public_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_row RECORD;
BEGIN
    DELETE FROM cbos.static_site_contents AS c
    WHERE c.tenant_id = p_tenant_id AND c.site_id = p_site_id AND c.public_id = p_public_id
    RETURNING c.id, c.path, c.object_key, c.rendered_files INTO v_row;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '内容未关联到站点');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_row.id, 'path', v_row.path, 'objectKey', v_row.object_key,
        'renderedFiles', v_row.rendered_files
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.site_published_posts(
    p_tenant_id bigint, p_site_id bigint, p_post_type text, p_limit integer
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(t ORDER BY (t->>'publishedAt') DESC NULLS LAST, (t->>'postId')::bigint DESC), '[]'::jsonb)
    FROM (
        SELECT jsonb_build_object(
            'id', p.id, 'postId', p.id, 'publicId', p.public_id, 'slug', p.slug,
            'title', p.title, 'excerpt', p.excerpt, 'content', p.content,
            'postType', p.post_type, 'status', p.status, 'visibility', p.visibility,
            'path', c.path, 'objectKey', c.object_key, 'mode', c.mode,
            'publishedAt', CASE WHEN p.published_at IS NULL THEN NULL
                                ELSE to_char(p.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END,
            'updatedAt', to_char(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) AS t, p.published_at, p.id AS "postId"
        FROM cbos.static_site_contents AS c
        JOIN cbos.posts AS p ON p.id = c.post_id AND p.tenant_id = c.tenant_id
        WHERE c.tenant_id = p_tenant_id AND c.site_id = p_site_id
          AND (p_post_type IS NULL OR p.post_type = p_post_type)
          AND p.status = 'published' AND p.visibility = 'public'
        ORDER BY p.published_at DESC NULLS LAST, p.id DESC
        LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500)
    ) AS ordered
$$;

CREATE OR REPLACE FUNCTION public.site_build_create(
    p_tenant_id bigint, p_site_id bigint, p_template_id bigint, p_settings_snapshot jsonb,
    p_snapshot_prefix text, p_preview_prefix text, p_source text,
    p_source_build_id bigint, p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT;
BEGIN
    IF EXISTS (
        SELECT 1 FROM cbos.static_site_builds AS b
        WHERE b.tenant_id = p_tenant_id AND b.site_id = p_site_id
          AND b.status IN ('generating', 'previewed', 'publishing')
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SITE_BUILD_IN_PROGRESS', 'message', '已有进行中的生成或发布');
    END IF;
    INSERT INTO cbos.static_site_builds
        (tenant_id, site_id, status, source, source_build_id, template_id,
         settings_snapshot, snapshot_prefix, preview_prefix, created_by)
    VALUES
        (p_tenant_id, p_site_id, 'generating', COALESCE(p_source, 'generate'), p_source_build_id,
         p_template_id, COALESCE(p_settings_snapshot, '{}'::jsonb), p_snapshot_prefix,
         p_preview_prefix, COALESCE(NULLIF(p_operator, ''), 'system'))
    RETURNING id INTO v_id;
    UPDATE cbos.static_site_builds
    SET snapshot_prefix = p_snapshot_prefix || v_id::text || '/',
        preview_prefix = CASE WHEN p_preview_prefix IS NULL THEN NULL
                              ELSE p_preview_prefix || v_id::text || '/' END
    WHERE id = v_id AND tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id,
        'snapshotPrefix', p_snapshot_prefix || v_id::text || '/',
        'previewPrefix', CASE WHEN p_preview_prefix IS NULL THEN NULL
                              ELSE p_preview_prefix || v_id::text || '/' END
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.site_build_get(p_tenant_id bigint, p_build_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', b.id, 'siteId', b.site_id, 'status', b.status, 'source', b.source,
        'sourceBuildId', b.source_build_id, 'templateId', b.template_id,
        'snapshotPrefix', b.snapshot_prefix, 'previewPrefix', b.preview_prefix,
        'pageCount', b.page_count, 'totalBytes', b.total_bytes,
        'diffSummary', b.diff_summary, 'errorCode', b.error_code,
        'errorMessage', b.error_message,
        'createdAt', to_char(b.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'publishedAt', CASE WHEN b.published_at IS NULL THEN NULL
                            ELSE to_char(b.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END
    )
    FROM cbos.static_site_builds AS b
    WHERE b.tenant_id = p_tenant_id AND b.id = p_build_id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.site_build_list(p_tenant_id bigint, p_site_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', b.id, 'siteId', b.site_id, 'status', b.status, 'source', b.source,
        'sourceBuildId', b.source_build_id, 'templateId', b.template_id,
        'snapshotPrefix', b.snapshot_prefix, 'previewPrefix', b.preview_prefix,
        'pageCount', b.page_count, 'totalBytes', b.total_bytes,
        'diffSummary', b.diff_summary, 'errorCode', b.error_code,
        'errorMessage', b.error_message,
        'createdAt', to_char(b.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'publishedAt', CASE WHEN b.published_at IS NULL THEN NULL
                            ELSE to_char(b.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END
    ) ORDER BY b.id DESC), '[]'::jsonb)
    FROM (
        SELECT * FROM cbos.static_site_builds AS b
        WHERE b.tenant_id = p_tenant_id AND b.site_id = p_site_id
        ORDER BY b.id DESC
        LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100)
    ) AS b
$$;

CREATE OR REPLACE FUNCTION public.site_build_update(p_tenant_id bigint, p_build_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_row RECORD;
BEGIN
    SELECT * INTO v_row FROM cbos.static_site_builds AS b
    WHERE b.id = p_build_id AND b.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '生成记录不存在');
    END IF;
    UPDATE cbos.static_site_builds
    SET status = CASE WHEN p_payload ? 'status' THEN p_payload->>'status' ELSE status END,
        page_count = CASE WHEN p_payload ? 'pageCount' THEN (p_payload->>'pageCount')::integer ELSE page_count END,
        total_bytes = CASE WHEN p_payload ? 'totalBytes' THEN (p_payload->>'totalBytes')::bigint ELSE total_bytes END,
        diff_summary = CASE WHEN p_payload ? 'diffSummary'
                            THEN p_payload->'diffSummary' ELSE diff_summary END,
        error_code = CASE WHEN p_payload ? 'errorCode' THEN p_payload->>'errorCode' ELSE NULL END,
        error_message = CASE WHEN p_payload ? 'errorMessage' THEN p_payload->>'errorMessage' ELSE NULL END,
        published_at = CASE WHEN p_payload ? 'publish' AND (p_payload->>'publish')::boolean
                            THEN NOW() ELSE published_at END
    WHERE id = p_build_id AND tenant_id = p_tenant_id;
    IF p_payload ? 'publish' AND (p_payload->>'publish')::boolean THEN
        UPDATE cbos.static_site_builds
        SET status = 'superseded'
        WHERE tenant_id = p_tenant_id AND site_id = v_row.site_id
          AND id <> p_build_id AND status IN ('previewed', 'publishing', 'published');
        UPDATE cbos.static_sites
        SET current_build_id = p_build_id, updated_at = NOW()
        WHERE id = v_row.site_id AND tenant_id = p_tenant_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_build_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.site_build_pages_replace(p_tenant_id bigint, p_build_id bigint, p_pages jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_count INTEGER;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM cbos.static_site_builds AS b
        WHERE b.id = p_build_id AND b.tenant_id = p_tenant_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '生成记录不存在');
    END IF;
    DELETE FROM cbos.static_site_build_pages WHERE build_id = p_build_id AND tenant_id = p_tenant_id;
    INSERT INTO cbos.static_site_build_pages
        (tenant_id, build_id, path, object_key, size_bytes, checksum, source, content_id)
    SELECT p_tenant_id, p_build_id,
           item->>'path', item->>'objectKey',
           COALESCE((item->>'sizeBytes')::integer, 0), COALESCE(item->>'checksum', ''),
           COALESCE(item->>'source', 'generated'),
           NULLIF(item->>'contentId', '')::bigint
    FROM jsonb_array_elements(COALESCE(p_pages, '[]'::jsonb)) AS item;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('count', v_count));
END;
$$;

CREATE OR REPLACE FUNCTION public.site_build_pages_list(p_tenant_id bigint, p_build_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', p.id, 'path', p.path, 'objectKey', p.object_key,
        'sizeBytes', p.size_bytes, 'checksum', p.checksum,
        'source', p.source, 'contentId', p.content_id
    ) ORDER BY p.path), '[]'::jsonb)
    FROM cbos.static_site_build_pages AS p
    JOIN cbos.static_site_builds AS b ON b.id = p.build_id AND b.tenant_id = p.tenant_id
    WHERE p.tenant_id = p_tenant_id AND p.build_id = p_build_id
$$;

CREATE OR REPLACE FUNCTION public.site_protected_template_files(p_tenant_id bigint, p_site_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(DISTINCT value), '[]'::jsonb)
    FROM cbos.static_site_builds AS b
    JOIN cbos.static_site_templates AS t
      ON t.id = b.template_id AND t.tenant_id = b.tenant_id
    CROSS JOIN LATERAL jsonb_array_elements_text(t.published_files) AS value
    WHERE b.tenant_id = p_tenant_id AND b.site_id = p_site_id
$$;

CREATE OR REPLACE FUNCTION public.site_pending_unpublish_count(p_tenant_id bigint, p_site_id bigint)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COUNT(*)::integer
    FROM cbos.static_site_contents AS c
    JOIN cbos.posts AS p ON p.id = c.post_id AND p.tenant_id = c.tenant_id
    WHERE c.tenant_id = p_tenant_id AND c.site_id = p_site_id
      AND (c.status = 'unpublished' OR p.status <> 'published' OR p.visibility <> 'public')
$$;
