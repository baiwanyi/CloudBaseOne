-- ============================================================================
-- 0007_media_rpc：供内容云函数访问 cbos.uploads 媒体库记录。
--
-- 说明：云函数经 CloudBase PG SDK 调用 public 下的 SECURITY DEFINER 函数，不拼接 SQL。
-- 安全：全部撤销 PUBLIC 执行权，仅授 service_role；租户条件由入参强制约束。
-- 约定：url 存云存储路径生成的原始链接，服务端读取时按路径重新签发短期访问链接。
-- 幂等：CREATE OR REPLACE 可重复执行；授权语句可重复执行。
-- ============================================================================

-- 媒体列表：按租户读取上传记录，支持按 MIME 前缀过滤与分页
CREATE OR REPLACE FUNCTION public.content_media_list(
    p_tenant_id text,
    p_limit integer,
    p_offset integer,
    p_mime_type text DEFAULT ''
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY item->>'createdAt' DESC), '[]'::jsonb)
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
            'createdAt', to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) AS item
        FROM cbos.uploads AS u
        WHERE u.tenant_id = p_tenant_id
          AND (p_mime_type = '' OR u.mime_type LIKE p_mime_type || '%')
        ORDER BY u.created_at DESC, u.id DESC
        LIMIT LEAST(GREATEST(p_limit, 1), 100)
        OFFSET GREATEST(p_offset, 0)
    ) AS listed
$$;

-- 媒体详情：按 ID 返回单条记录，供服务端取得云存储路径后执行删除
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
                'createdAt', to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            )
            FROM cbos.uploads AS u
            WHERE u.tenant_id = p_tenant_id AND u.id = p_upload_id
            LIMIT 1
        ),
        'null'::jsonb
    )
$$;

-- 媒体登记：同一租户与云存储路径重复时更新元数据，保证上传重试幂等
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
        title = EXCLUDED.title,
        uploaded_by = EXCLUDED.uploaded_by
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

REVOKE ALL ON FUNCTION public.content_media_list(text, integer, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_get(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_register(text, text, text, text, bigint, integer, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_update(text, bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_media_delete(text, bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.content_media_list(text, integer, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_get(text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_register(text, text, text, text, bigint, integer, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_update(text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_media_delete(text, bigint) TO service_role;
