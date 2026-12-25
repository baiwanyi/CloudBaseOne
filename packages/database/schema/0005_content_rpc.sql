-- ============================================================================
-- 0005_content_rpc：内容、分类、媒体、菜单与上传关系的 RPC 定义
--
-- 说明：共享 PG 无 TCP 连接串，云函数经 app.rdb() + API Key 调用 public 下的 SECURITY DEFINER 函数。
-- 公开读取：强制过滤 status=published 且 visibility=public，字段白名单经 jsonb_build_object 控制。
-- 安全：全部函数固定 search_path、撤销 PUBLIC 执行权、仅授 service_role；表名限定 cms，入参一律占位符。
-- 幂等：CREATE OR REPLACE 与 DROP TRIGGER IF EXISTS 可重复执行。
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 内容读写
-- ----------------------------------------------------------------------------

-- 公开列表：按租户 + 类型读取已发布公开内容，分页并限制单页上限
CREATE OR REPLACE FUNCTION public.content_public_list(
    p_tenant_id text,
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

-- 公开详情：按不可变 public_id 读取单条已发布公开内容（形参 p_slug 承载 public_id，不含元数据）
CREATE OR REPLACE FUNCTION public.content_public_detail(p_tenant_id text, p_post_type text, p_slug text)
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
              AND p.public_id = p_slug
              AND p.status = 'published'
              AND p.visibility = 'public'
            LIMIT 1
        ),
        'null'::jsonb
    )
$$;

-- 管理列表：按租户读取全部状态并统计匹配总数（调用方须已通过会话权限校验）
CREATE OR REPLACE FUNCTION public.content_admin_list(
    p_tenant_id text,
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

-- 管理详情：按不可变 public_id 读取单条（含正文与元数据白名单）
CREATE OR REPLACE FUNCTION public.content_admin_get(p_tenant_id text, p_public_id text)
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

-- 管理写入：新建或更新内容，首次发布时写入 published_at
CREATE OR REPLACE FUNCTION public.content_admin_upsert(
    p_tenant_id text,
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

-- 管理删除：硬删除内容及其级联元数据
CREATE OR REPLACE FUNCTION public.content_admin_delete(p_tenant_id text, p_post_id bigint)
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
CREATE OR REPLACE FUNCTION public.content_admin_publish(p_tenant_id text, p_post_id bigint, p_status text)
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

-- ----------------------------------------------------------------------------
-- 分类法读写
-- ----------------------------------------------------------------------------

-- 分类法列表：按租户读取分类/标签树
CREATE OR REPLACE FUNCTION public.content_term_list(p_tenant_id text, p_taxonomy text)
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
CREATE OR REPLACE FUNCTION public.content_term_public_list(p_tenant_id text, p_taxonomy text)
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

-- 分类写入：新建或更新分类本体与分类法行
CREATE OR REPLACE FUNCTION public.content_term_upsert(
    p_tenant_id text,
    p_term_id bigint,
    p_taxonomy text,
    p_name text,
    p_slug text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_term_id bigint;
    v_taxonomy_id bigint;
BEGIN
    IF p_term_id > 0 THEN
        SELECT tt.term_id INTO v_term_id
        FROM cbos.term_taxonomy AS tt
        WHERE tt.tenant_id = p_tenant_id AND tt.id = p_term_id AND tt.taxonomy = p_taxonomy;
        IF v_term_id IS NULL THEN
            RETURN 'null'::jsonb;
        END IF;
        UPDATE cbos.terms AS t SET
            name = p_name,
            slug = p_slug,
            updated_at = NOW()
        WHERE t.tenant_id = p_tenant_id AND t.id = v_term_id;
        RETURN jsonb_build_object('id', p_term_id);
    ELSE
        INSERT INTO cbos.terms (tenant_id, name, slug)
        VALUES (p_tenant_id, p_name, p_slug)
        RETURNING id INTO v_term_id;
        INSERT INTO cbos.term_taxonomy (tenant_id, term_id, taxonomy)
        VALUES (p_tenant_id, v_term_id, p_taxonomy)
        RETURNING id INTO v_taxonomy_id;
        RETURN jsonb_build_object('id', v_taxonomy_id);
    END IF;
END $$;

-- 分类删除：移除分类法行并在无其他分类法引用时清理孤立术语
CREATE OR REPLACE FUNCTION public.content_term_delete(
    p_tenant_id text,
    p_term_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_term_id bigint;
BEGIN
    SELECT term_id INTO v_term_id
    FROM cbos.term_taxonomy
    WHERE tenant_id = p_tenant_id AND id = p_term_id;
    IF v_term_id IS NULL THEN
        RETURN 'null'::jsonb;
    END IF;

    DELETE FROM cbos.term_taxonomy
    WHERE tenant_id = p_tenant_id AND id = p_term_id;

    IF NOT EXISTS (
        SELECT 1 FROM cbos.term_taxonomy
        WHERE tenant_id = p_tenant_id AND term_id = v_term_id
    ) THEN
        DELETE FROM cbos.terms
        WHERE tenant_id = p_tenant_id AND id = v_term_id;
    END IF;

    RETURN jsonb_build_object('id', p_term_id);
END $$;

-- ----------------------------------------------------------------------------
-- 媒体读写
-- ----------------------------------------------------------------------------

-- 媒体列表：按租户读取上传记录，返回 items 与匹配总数 total
CREATE OR REPLACE FUNCTION public.content_media_list(
    p_tenant_id text,
    p_limit integer,
    p_offset integer,
    p_mime_type text DEFAULT '',
    p_uploaded_by text DEFAULT ''
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH filtered AS (
        SELECT u.*
        FROM cbos.uploads AS u
        WHERE u.tenant_id = p_tenant_id
          AND (p_mime_type = '' OR u.mime_type LIKE p_mime_type || '%')
          AND (p_uploaded_by = '' OR u.uploaded_by = p_uploaded_by)
    ), matched AS (
        SELECT COUNT(*)::bigint AS value FROM filtered
    )
    SELECT jsonb_build_object(
        'items', COALESCE(
            (
                SELECT jsonb_agg(item ORDER BY item->>'createdAt' DESC)
                FROM (
                    SELECT jsonb_build_object(
                        'id', u.id,
                        'fileKey', u.file_key,
                        'url', u.url,
                        'mimeType', u.mime_type,
                        'sizeBytes', u.size_bytes,
                        'width', u.width,
                        'height', u.height,
                        'title', u.title,
                        'uploadedBy', u.uploaded_by,
                        'createdAt', to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                    ) AS item
                    FROM filtered AS u
                    ORDER BY u.created_at DESC, u.id DESC
                    LIMIT LEAST(GREATEST(p_limit, 1), 100)
                    OFFSET GREATEST(p_offset, 0)
                ) AS listed
            ),
            '[]'::jsonb
        ),
        'total', (SELECT value FROM matched)
    )
$$;

-- 媒体详情：按 ID 返回单条记录
CREATE OR REPLACE FUNCTION public.content_media_get(p_tenant_id text, p_upload_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(
        (
            SELECT jsonb_build_object(
                'id', u.id,
                'fileKey', u.file_key,
                'url', u.url,
                'mimeType', u.mime_type,
                'sizeBytes', u.size_bytes,
                'width', u.width,
                'height', u.height,
                'title', u.title,
                'uploadedBy', u.uploaded_by,
                'createdAt', to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            )
            FROM cbos.uploads AS u
            WHERE u.tenant_id = p_tenant_id AND u.id = p_upload_id
            LIMIT 1
        ),
        'null'::jsonb
    )
$$;

-- 媒体登记：内容寻址冲突保留首次上传者，仅更新元数据与长期链接
CREATE OR REPLACE FUNCTION public.content_media_register(
    p_tenant_id text,
    p_file_key text,
    p_url text,
    p_mime_type text,
    p_size_bytes bigint,
    p_width integer,
    p_height integer,
    p_title text,
    p_uploaded_by text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id bigint;
BEGIN
    INSERT INTO cbos.uploads (
        tenant_id, file_key, url, mime_type, size_bytes, width, height, title, uploaded_by
    )
    VALUES (
        p_tenant_id, p_file_key, p_url, p_mime_type, p_size_bytes, p_width, p_height,
        p_title, NULLIF(p_uploaded_by, '')
    )
    ON CONFLICT (tenant_id, file_key) DO UPDATE SET
        url = EXCLUDED.url,
        mime_type = EXCLUDED.mime_type,
        size_bytes = EXCLUDED.size_bytes,
        width = EXCLUDED.width,
        height = EXCLUDED.height,
        title = EXCLUDED.title
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('id', v_id);
END $$;

-- 媒体改名：只更新展示标题，不触碰云存储路径
CREATE OR REPLACE FUNCTION public.content_media_update(
    p_tenant_id text,
    p_upload_id bigint,
    p_title text
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH updated AS (
        UPDATE cbos.uploads
        SET title = p_title
        WHERE tenant_id = p_tenant_id AND id = p_upload_id
        RETURNING id
    )
    SELECT jsonb_build_object('id', id) FROM updated
$$;

-- 媒体删除：返回被删记录的云存储路径，供调用方清理云端文件
CREATE OR REPLACE FUNCTION public.content_media_delete(p_tenant_id text, p_upload_id bigint)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH removed AS (
        DELETE FROM cbos.uploads
        WHERE tenant_id = p_tenant_id AND id = p_upload_id
        RETURNING id, file_key
    )
    SELECT jsonb_build_object('id', id, 'fileKey', file_key) FROM removed
$$;

-- 孤儿对象清理：批量返回已在 cbos.uploads 登记的 file_key
CREATE OR REPLACE FUNCTION public.content_media_orphan_check(
    p_tenant_id text,
    p_file_keys text[]
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(u.file_key), '[]'::jsonb)
    FROM cbos.uploads AS u
    WHERE u.tenant_id = p_tenant_id
      AND u.file_key = ANY(p_file_keys)
$$;

-- ----------------------------------------------------------------------------
-- 菜单读写
-- ----------------------------------------------------------------------------

-- 菜单字段透视：把 postmeta 键值转为菜单列，非法排序值按 0 处理
CREATE OR REPLACE FUNCTION public._menu_rows(p_tenant_id text, p_published_only boolean)
RETURNS TABLE (
    id bigint,
    title text,
    path text,
    permission text,
    icon text,
    group_key text,
    group_title text,
    group_order integer,
    menu_order integer,
    parent_id bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT
        p.id,
        p.title,
        p.slug,
        COALESCE(MAX(CASE WHEN m.meta_key = 'permission' THEN m.meta_value END), '') AS permission,
        COALESCE(MAX(CASE WHEN m.meta_key = 'icon' THEN m.meta_value END), '') AS icon,
        COALESCE(MAX(CASE WHEN m.meta_key = 'groupKey' THEN m.meta_value END), 'default') AS group_key,
        COALESCE(MAX(CASE WHEN m.meta_key = 'groupTitle' THEN m.meta_value END), '常用') AS group_title,
        CASE
            WHEN MAX(CASE WHEN m.meta_key = 'groupOrder' THEN m.meta_value END) ~ '^-?[0-9]+$'
            THEN MAX(CASE WHEN m.meta_key = 'groupOrder' THEN m.meta_value END)::integer
            ELSE 0
        END AS group_order,
        CASE
            WHEN MAX(CASE WHEN m.meta_key = 'order' THEN m.meta_value END) ~ '^-?[0-9]+$'
            THEN MAX(CASE WHEN m.meta_key = 'order' THEN m.meta_value END)::integer
            ELSE 0
        END AS menu_order,
        p.parent_id
    FROM cbos.posts AS p
    LEFT JOIN cbos.postmeta AS m
        ON m.tenant_id = p.tenant_id AND m.post_id = p.id
    WHERE p.tenant_id = p_tenant_id
      AND p.post_type = 'menu'
      AND (NOT p_published_only OR (p.status = 'published' AND p.visibility = 'public'))
    GROUP BY p.id, p.title, p.slug, p.parent_id
$$;

-- 公开菜单：仅返回已发布且公开可见的菜单项
CREATE OR REPLACE FUNCTION public.content_menu_public_list(p_tenant_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY group_order, menu_order, title), '[]'::jsonb)
    FROM (
        SELECT jsonb_build_object(
            'id', id,
            'title', title,
            'path', path,
            'permission', permission,
            'icon', icon,
            'groupKey', group_key,
            'groupTitle', group_title,
            'groupOrder', group_order,
            'order', menu_order,
            'parentId', parent_id
        ) AS item,
        group_order,
        menu_order,
        title
        FROM public._menu_rows(p_tenant_id, true)
    ) AS listed
$$;

-- 管理菜单：返回全部菜单项，供后台排序、改名与权限维护
CREATE OR REPLACE FUNCTION public.content_menu_admin_list(p_tenant_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY group_order, menu_order, title), '[]'::jsonb)
    FROM (
        SELECT jsonb_build_object(
            'id', id,
            'title', title,
            'path', path,
            'permission', permission,
            'icon', icon,
            'groupKey', group_key,
            'groupTitle', group_title,
            'groupOrder', group_order,
            'order', menu_order,
            'parentId', parent_id
        ) AS item,
        group_order,
        menu_order,
        title
        FROM public._menu_rows(p_tenant_id, false)
    ) AS listed
$$;

-- 菜单写入：新建或更新菜单主体，并同步全部展示元数据
CREATE OR REPLACE FUNCTION public.content_menu_upsert(
    p_tenant_id text,
    p_menu_id bigint,
    p_path text,
    p_title text,
    p_permission text,
    p_icon text,
    p_group_key text,
    p_group_title text,
    p_group_order integer,
    p_menu_order integer,
    p_parent_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id bigint;
BEGIN
    IF p_menu_id > 0 THEN
        UPDATE cbos.posts AS p
        SET slug = p_path,
            title = p_title,
            parent_id = p_parent_id,
            status = 'published',
            visibility = 'public',
            published_at = COALESCE(p.published_at, NOW()),
            updated_at = NOW()
        WHERE p.tenant_id = p_tenant_id AND p.id = p_menu_id AND p.post_type = 'menu'
        RETURNING p.id INTO v_id;
    ELSE
        INSERT INTO cbos.posts (
            tenant_id, post_type, slug, title, status, visibility, parent_id, published_at
        )
        VALUES (
            p_tenant_id, 'menu', p_path, p_title, 'published', 'public', p_parent_id, NOW()
        )
        RETURNING id INTO v_id;
    END IF;

    IF v_id IS NULL THEN
        RETURN 'null'::jsonb;
    END IF;

    INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
    VALUES
        (p_tenant_id, v_id, 'permission', COALESCE(p_permission, '')),
        (p_tenant_id, v_id, 'icon', COALESCE(p_icon, '')),
        (p_tenant_id, v_id, 'groupKey', p_group_key),
        (p_tenant_id, v_id, 'groupTitle', p_group_title),
        (p_tenant_id, v_id, 'groupOrder', p_group_order::text),
        (p_tenant_id, v_id, 'order', p_menu_order::text)
    ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
        SET meta_value = EXCLUDED.meta_value;

    RETURN jsonb_build_object('id', v_id);
END $$;

-- 菜单删除：级联清理 postmeta
CREATE OR REPLACE FUNCTION public.content_menu_delete(p_tenant_id text, p_menu_id bigint)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH removed AS (
        DELETE FROM cbos.posts
        WHERE tenant_id = p_tenant_id AND id = p_menu_id AND post_type = 'menu'
        RETURNING id
    )
    SELECT jsonb_build_object('id', id) FROM removed
$$;

-- ----------------------------------------------------------------------------
-- 正文图片引用同步
-- ----------------------------------------------------------------------------

-- 全量同步：清空该引用方旧关系后按 file_key 精确匹配已登记媒体批量写入
CREATE OR REPLACE FUNCTION public.content_upload_relation_sync(
    p_tenant_id text,
    p_ref_type text,
    p_ref_id bigint,
    p_file_keys text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_synced integer;
BEGIN
    DELETE FROM cbos.upload_relations
    WHERE tenant_id = p_tenant_id AND ref_type = p_ref_type AND ref_id = p_ref_id;

    WITH targets AS (
        SELECT DISTINCT u.id AS upload_id
        FROM cbos.uploads AS u
        WHERE u.tenant_id = p_tenant_id
          AND u.file_key = ANY(p_file_keys)
    )
    INSERT INTO cbos.upload_relations (tenant_id, upload_id, ref_type, ref_id)
    SELECT p_tenant_id, targets.upload_id, p_ref_type, p_ref_id FROM targets;

    GET DIAGNOSTICS v_synced = ROW_COUNT;
    RETURN jsonb_build_object('synced', v_synced);
END $$;

-- 引用明细：关联 cbos.posts 返回引用方标题与 slug，供删除保护与关联查询共用
CREATE OR REPLACE FUNCTION public.content_upload_relation_list(
    p_tenant_id text,
    p_upload_id bigint
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'refType', r.ref_type,
        'refId', r.ref_id,
        'postTitle', COALESCE(p.title, ''),
        'postSlug', COALESCE(p.slug, '')
    ) ORDER BY r.ref_id), '[]'::jsonb)
    FROM cbos.upload_relations AS r
    LEFT JOIN cbos.posts AS p ON p.id = r.ref_id AND p.tenant_id = r.tenant_id
    WHERE r.tenant_id = p_tenant_id AND r.upload_id = p_upload_id
$$;

-- 正文触发器：提取 http/https 图片 URL，去重上限 200，剥离域名取 fileKey 后同步关系
CREATE OR REPLACE FUNCTION public.trigger_post_upload_relations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_file_keys text[];
BEGIN
    IF NEW.content IS NULL OR NEW.content = '' THEN
        PERFORM public.content_upload_relation_sync(NEW.tenant_id, NEW.post_type, NEW.id, ARRAY[]::text[]);
        RETURN NEW;
    END IF;

    SELECT COALESCE(ARRAY_AGG(DISTINCT key), ARRAY[]::text[]) INTO v_file_keys
    FROM (
        SELECT split_part(
            regexp_replace(m[1], '^https?://[^/]+/', ''),
            '?', 1
        ) AS key
        FROM regexp_matches(
            NEW.content,
            '(?:src\s*=\s*["'']|!\[[^\]]*\]\()\s*(https?://[^\s"''<>)]+)',
            'gi'
        ) AS m
        LIMIT 200
    ) AS extracted
    WHERE key <> '' AND length(key) <= 2048;

    PERFORM public.content_upload_relation_sync(NEW.tenant_id, NEW.post_type, NEW.id, v_file_keys);
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_post_upload_relations ON cbos.posts;
CREATE TRIGGER trg_post_upload_relations
AFTER INSERT OR UPDATE OF content, post_type ON cbos.posts
FOR EACH ROW EXECUTE FUNCTION public.trigger_post_upload_relations();

-- ----------------------------------------------------------------------------
-- 执行权限收口
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.content_public_list(text, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_public_detail(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_list(text, text, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_get(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_upsert(text, bigint, text, text, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_delete(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_publish(text, bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_term_list(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_term_public_list(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_term_upsert(text, bigint, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_term_delete(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_list(text, integer, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_get(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_register(text, text, text, text, bigint, integer, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_update(text, bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_delete(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_orphan_check(text, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._menu_rows(text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_public_list(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_admin_list(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_upsert(text, bigint, text, text, text, text, text, text, integer, integer, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_delete(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_upload_relation_sync(text, text, bigint, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_upload_relation_list(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.trigger_post_upload_relations() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.content_public_list(text, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_public_detail(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_list(text, text, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_get(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_upsert(text, bigint, text, text, text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_delete(text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_publish(text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_term_list(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_term_public_list(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_term_upsert(text, bigint, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_term_delete(text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_list(text, integer, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_get(text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_register(text, text, text, text, bigint, integer, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_update(text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_delete(text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_orphan_check(text, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public._menu_rows(text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_public_list(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_admin_list(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_upsert(text, bigint, text, text, text, text, text, text, integer, integer, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_delete(text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_upload_relation_sync(text, text, bigint, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_upload_relation_list(text, bigint) TO service_role;
