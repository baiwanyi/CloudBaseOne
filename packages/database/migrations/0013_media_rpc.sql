-- ============================================================================
-- 0013_media_rpc：媒体列表/详情补出 uploadedBy 并支持按上传者筛选；冲突去重保留首次上传者。
--
-- 说明：content_media_list 增加带默认值的 p_uploaded_by 参数并补出匹配总数 total，需先 DROP 旧重载再创建。
-- 安全：全部函数固定 search_path，撤销 PUBLIC 执行权，仅授 service_role。
-- 幂等：DROP IF EXISTS + CREATE OR REPLACE 可重复执行；授权语句可重复执行。
-- ============================================================================

DROP FUNCTION IF EXISTS public.content_media_list(text, integer, integer, text);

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

-- 内容寻址冲突保留首次上传者，仅更新元数据与长期链接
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

-- 孤儿对象清理：批量判断桶内 file_key 是否已在 cbos.uploads 登记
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

REVOKE ALL ON FUNCTION public.content_media_orphan_check(text, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_list(text, integer, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_get(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_register(text, text, text, text, bigint, integer, integer, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.content_media_orphan_check(text, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_list(text, integer, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_get(text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_register(text, text, text, text, bigint, integer, integer, text, text) TO service_role;
