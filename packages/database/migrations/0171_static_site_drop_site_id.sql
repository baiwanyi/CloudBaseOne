-- ============================================================================
-- 0171_static_site_drop_site_id：静态站点域单站点化
--
-- 建模约定：租户与站点一一对应，子表不再冗余 site_id 列，RPC 去掉 p_site_id 参数；
-- 函数内部经 (tenant_id, status='active') 定位唯一站点，jsonb 输出去掉 siteId 字段。
-- 幂等与安全：约束与索引以 IF EXISTS 后重建；删除未被代码引用的 site_list/site_delete。
-- ============================================================================

-- ── 表结构：删除子表 site_id 列并重建约束与索引 ──

ALTER TABLE cbos.static_site_templates DROP CONSTRAINT IF EXISTS uq_static_site_templates_version;
ALTER TABLE cbos.static_site_templates DROP CONSTRAINT IF EXISTS static_site_templates_site_id_fkey;
DROP INDEX IF EXISTS cbos.idx_static_site_templates_site;
ALTER TABLE cbos.static_site_templates DROP COLUMN IF EXISTS site_id;
ALTER TABLE cbos.static_site_templates
    ADD CONSTRAINT uq_static_site_templates_version UNIQUE (tenant_id, name, version);
CREATE INDEX IF NOT EXISTS idx_static_site_templates_status ON cbos.static_site_templates (tenant_id, status);

ALTER TABLE cbos.static_site_builds DROP CONSTRAINT IF EXISTS uq_static_site_builds_active;
ALTER TABLE cbos.static_site_builds DROP CONSTRAINT IF EXISTS static_site_builds_site_id_fkey;
DROP INDEX IF EXISTS cbos.idx_static_site_builds_site;
ALTER TABLE cbos.static_site_builds DROP COLUMN IF EXISTS site_id;
CREATE UNIQUE INDEX IF NOT EXISTS uq_static_site_builds_active
    ON cbos.static_site_builds (tenant_id)
    WHERE status IN ('generating', 'previewed', 'publishing');
CREATE INDEX IF NOT EXISTS idx_static_site_builds_tenant ON cbos.static_site_builds (tenant_id, created_at DESC);

ALTER TABLE cbos.static_site_contents DROP CONSTRAINT IF EXISTS uq_static_site_contents_post;
ALTER TABLE cbos.static_site_contents DROP CONSTRAINT IF EXISTS uq_static_site_contents_path;
ALTER TABLE cbos.static_site_contents DROP CONSTRAINT IF EXISTS static_site_contents_site_id_fkey;
DROP INDEX IF EXISTS cbos.idx_static_site_contents_status;
ALTER TABLE cbos.static_site_contents DROP COLUMN IF EXISTS site_id;
ALTER TABLE cbos.static_site_contents
    ADD CONSTRAINT uq_static_site_contents_post UNIQUE (tenant_id, post_id);
ALTER TABLE cbos.static_site_contents
    ADD CONSTRAINT uq_static_site_contents_path UNIQUE (tenant_id, path);
CREATE INDEX IF NOT EXISTS idx_static_site_contents_status
    ON cbos.static_site_contents (tenant_id, status, updated_at DESC);

-- ── 模板 RPC ──

CREATE OR REPLACE FUNCTION public.site_template_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'version', t.version,
        'packageKey', t.package_key, 'checksum', t.checksum, 'manifest', t.manifest,
        'publishedPrefix', t.published_prefix, 'publishedFiles', t.published_files,
        'status', t.status,
        'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'activatedAt', CASE WHEN t.activated_at IS NULL THEN NULL
                            ELSE to_char(t.activated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END
    ) ORDER BY t.id DESC), '[]'::jsonb)
    FROM cbos.static_site_templates AS t
    WHERE t.tenant_id = p_tenant_id AND t.status <> 'deleted'
$$;

CREATE OR REPLACE FUNCTION public.site_template_get(p_tenant_id bigint, p_template_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', t.id, 'name', t.name, 'version', t.version,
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
    v_site_id   BIGINT := (SELECT s.id FROM cbos.static_sites AS s
                           WHERE s.tenant_id = p_tenant_id AND s.status = 'active' LIMIT 1);
    v_id        BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_action    TEXT := COALESCE(p_payload->>'action', 'create');
    v_prefix    TEXT;
    v_files     JSONB;
    v_row       RECORD;
BEGIN
    IF v_site_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '站点不存在');
    END IF;
    IF v_action = 'activate' THEN
        SELECT * INTO v_row FROM cbos.static_site_templates AS t
        WHERE t.id = v_id AND t.tenant_id = p_tenant_id AND t.status <> 'deleted'
        FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '模板版本不存在');
        END IF;
        v_prefix := 'theme/' || v_id::text || '/';
        v_files := COALESCE(p_payload->'publishedFiles', '[]'::jsonb);
        UPDATE cbos.static_site_templates
        SET status = 'superseded'
        WHERE tenant_id = p_tenant_id AND status = 'active' AND id <> v_id;
        UPDATE cbos.static_site_templates
        SET status = 'active', published_prefix = v_prefix, published_files = v_files,
            activated_at = NOW()
        WHERE id = v_id AND tenant_id = p_tenant_id;
        UPDATE cbos.static_sites
        SET active_template_id = v_id, updated_at = NOW()
        WHERE id = v_site_id AND tenant_id = p_tenant_id;
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'publishedPrefix', v_prefix));
    END IF;
    IF COALESCE(p_payload->>'name', '') = ''
       OR COALESCE(p_payload->>'version', '') = '' OR COALESCE(p_payload->>'packageKey', '') = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模板信息不完整');
    END IF;
    INSERT INTO cbos.static_site_templates
        (tenant_id, name, version, package_key, checksum, manifest, status, created_by)
    VALUES
        (p_tenant_id, p_payload->>'name', p_payload->>'version',
         p_payload->>'packageKey', COALESCE(p_payload->>'checksum', ''),
         COALESCE(p_payload->'manifest', '{}'::jsonb), 'inactive',
         COALESCE(NULLIF(p_operator, ''), 'system'))
    ON CONFLICT (tenant_id, name, version) DO UPDATE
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

-- ── 内容关联 RPC ──

CREATE OR REPLACE FUNCTION public.site_content_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', c.id, 'postId', c.post_id, 'publicId', c.public_id,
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
    WHERE c.tenant_id = p_tenant_id
$$;

CREATE OR REPLACE FUNCTION public.site_content_get(p_tenant_id bigint, p_public_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', c.id, 'postId', c.post_id, 'publicId', c.public_id,
        'contentType', c.content_type, 'title', p.title, 'slug', p.slug,
        'mode', c.mode, 'status', c.status, 'path', c.path, 'objectKey', c.object_key,
        'renderedHash', c.rendered_hash, 'renderedFiles', c.rendered_files,
        'sourcePackageKey', c.source_package_key, 'errorCode', c.error_code,
        'errorMessage', c.error_message
    )
    FROM cbos.static_site_contents AS c
    JOIN cbos.posts AS p ON p.id = c.post_id AND p.tenant_id = c.tenant_id
    WHERE c.tenant_id = p_tenant_id AND c.public_id = p_public_id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.site_content_candidates(p_tenant_id bigint)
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
            WHERE c.post_id = p.id AND c.tenant_id = p_tenant_id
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
    v_site_id   BIGINT := (SELECT s.id FROM cbos.static_sites AS s
                           WHERE s.tenant_id = p_tenant_id AND s.status = 'active' LIMIT 1);
    v_post_id   BIGINT := COALESCE(NULLIF(p_payload->>'postId', '')::bigint, 0);
    v_public_id TEXT := p_payload->>'publicId';
    v_path      TEXT := NULLIF(p_payload->>'path', '');
    v_id        BIGINT;
    v_conflict  BIGINT;
BEGIN
    IF v_site_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '站点不存在');
    END IF;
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
            WHERE tenant_id = p_tenant_id AND path = v_path LIMIT 1;
            IF v_conflict IS NOT NULL THEN
                RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '页面访问路径已被占用');
            END IF;
        END IF;
        INSERT INTO cbos.static_site_contents
            (tenant_id, post_id, public_id, content_type, mode, status, path, object_key)
        SELECT p_tenant_id, p.id, p.public_id, p.post_type, 'template', 'linked',
               v_path, NULLIF(p_payload->>'objectKey', '')
        FROM cbos.posts AS p
        WHERE p.id = v_post_id AND p.tenant_id = p_tenant_id
        ON CONFLICT (tenant_id, post_id) DO UPDATE
            SET status = 'linked', updated_at = NOW()
        RETURNING id INTO v_id;
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id));
    END IF;
    IF v_public_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '缺少内容公开标识');
    END IF;
    SELECT id INTO v_id FROM cbos.static_site_contents
    WHERE tenant_id = p_tenant_id AND public_id = v_public_id FOR UPDATE;
    IF v_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '内容未关联到站点');
    END IF;
    IF v_path IS NOT NULL THEN
        SELECT id INTO v_conflict FROM cbos.static_site_contents
        WHERE tenant_id = p_tenant_id AND path = v_path AND id <> v_id LIMIT 1;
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

CREATE OR REPLACE FUNCTION public.site_content_delete(p_tenant_id bigint, p_public_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_row RECORD;
BEGIN
    DELETE FROM cbos.static_site_contents AS c
    WHERE c.tenant_id = p_tenant_id AND c.public_id = p_public_id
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
    p_tenant_id bigint, p_post_type text, p_limit integer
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
        WHERE c.tenant_id = p_tenant_id
          AND (p_post_type IS NULL OR p.post_type = p_post_type)
          AND p.status = 'published' AND p.visibility = 'public'
        ORDER BY p.published_at DESC NULLS LAST, p.id DESC
        LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500)
    ) AS ordered
$$;

-- ── 生成与发布 RPC ──

CREATE OR REPLACE FUNCTION public.site_build_create(
    p_tenant_id bigint, p_template_id bigint, p_settings_snapshot jsonb,
    p_snapshot_prefix text, p_preview_prefix text, p_source text,
    p_source_build_id bigint, p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_site_id BIGINT := (SELECT s.id FROM cbos.static_sites AS s
                         WHERE s.tenant_id = p_tenant_id AND s.status = 'active' LIMIT 1);
    v_id BIGINT;
BEGIN
    IF v_site_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '站点不存在');
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.static_site_builds AS b
        WHERE b.tenant_id = p_tenant_id
          AND b.status IN ('generating', 'previewed', 'publishing')
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SITE_BUILD_IN_PROGRESS', 'message', '已有进行中的生成或发布');
    END IF;
    INSERT INTO cbos.static_site_builds
        (tenant_id, status, source, source_build_id, template_id,
         settings_snapshot, snapshot_prefix, preview_prefix, created_by)
    VALUES
        (p_tenant_id, 'generating', COALESCE(p_source, 'generate'), p_source_build_id,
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
        'id', b.id, 'status', b.status, 'source', b.source,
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

CREATE OR REPLACE FUNCTION public.site_build_list(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', b.id, 'status', b.status, 'source', b.source,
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
        WHERE b.tenant_id = p_tenant_id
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
        WHERE tenant_id = p_tenant_id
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

CREATE OR REPLACE FUNCTION public.site_protected_template_files(p_tenant_id bigint)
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
    WHERE b.tenant_id = p_tenant_id
$$;

CREATE OR REPLACE FUNCTION public.site_pending_unpublish_count(p_tenant_id bigint)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COUNT(*)::integer
    FROM cbos.static_site_contents AS c
    JOIN cbos.posts AS p ON p.id = c.post_id AND p.tenant_id = c.tenant_id
    WHERE c.tenant_id = p_tenant_id
      AND (c.status = 'unpublished' OR p.status <> 'published' OR p.visibility <> 'public')
$$;

-- ── 清理：多站点列表与删除端点未被代码引用 ──

DROP FUNCTION IF EXISTS public.site_list(bigint);
DROP FUNCTION IF EXISTS public.site_delete(bigint, bigint, text);
