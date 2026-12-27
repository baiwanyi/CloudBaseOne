-- ============================================================================
-- 0094_display_playlist：外向屏闲时广告轮播配置与播放项。
-- 约定：轮播按租户与可选门店配置，store_id 为空表示全局配置；播放项引用已登记文件并保留顺序。
-- 安全：两表启用 ENABLE + FORCE RLS；公开 RPC 仅返回媒体 URL、MIME 与顺序白名单字段，不暴露上传者或存储路径。
-- 幂等：CREATE TABLE / INDEX / POLICY 与 CREATE OR REPLACE FUNCTION 可重复执行。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.display_playlist (
    id               BIGSERIAL PRIMARY KEY,
    tenant_id        BIGINT NOT NULL,
    store_id         BIGINT NULL,
    name             TEXT NOT NULL,
    play_mode        TEXT NOT NULL DEFAULT 'ORDER' CHECK (play_mode IN ('ORDER', 'RANDOM')),
    transition       TEXT NOT NULL DEFAULT 'FADE' CHECK (transition IN ('FADE', 'SLIDE', 'NONE')),
    interval_seconds INTEGER NOT NULL DEFAULT 8 CHECK (interval_seconds BETWEEN 1 AND 120),
    is_enabled       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_display_playlist_name CHECK (char_length(name) BETWEEN 1 AND 128)
);
CREATE INDEX IF NOT EXISTS idx_display_playlist_tenant_store
    ON cbos.display_playlist (tenant_id, store_id, is_enabled);

CREATE TABLE IF NOT EXISTS cbos.display_playlist_item (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    playlist_id BIGINT NOT NULL REFERENCES cbos.display_playlist (id) ON DELETE CASCADE,
    file_id     BIGINT NOT NULL REFERENCES cbos.file (id) ON DELETE CASCADE,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_display_playlist_item UNIQUE (tenant_id, playlist_id, file_id)
);
CREATE INDEX IF NOT EXISTS idx_display_playlist_item_order
    ON cbos.display_playlist_item (tenant_id, playlist_id, sort_order, id);

ALTER TABLE cbos.display_playlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.display_playlist FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos.display_playlist;
CREATE POLICY tenant_isolation ON cbos.display_playlist
    USING (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant', true), '')::bigint, 1))
    WITH CHECK (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant', true), '')::bigint, 1));

ALTER TABLE cbos.display_playlist_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.display_playlist_item FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos.display_playlist_item;
CREATE POLICY tenant_isolation ON cbos.display_playlist_item
    USING (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant', true), '')::bigint, 1))
    WITH CHECK (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant', true), '')::bigint, 1));

-- 管理端读取单条轮播配置与播放项
CREATE OR REPLACE FUNCTION public.display_playlist_admin_get(
    p_tenant_id bigint,
    p_playlist_id bigint
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT CASE WHEN p.id IS NULL THEN NULL::jsonb ELSE jsonb_build_object(
        'id', p.id,
        'storeId', p.store_id,
        'name', p.name,
        'playMode', p.play_mode,
        'transition', p.transition,
        'intervalSeconds', p.interval_seconds,
        'isEnabled', p.is_enabled,
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'fileId', i.file_id,
                'fileName', f.file_name,
                'mimeType', f.mime_type,
                'url', f.file_url,
                'sortOrder', i.sort_order
            ) ORDER BY i.sort_order, i.id)
            FROM cbos.display_playlist_item AS i
            JOIN cbos.file AS f
              ON f.id = i.file_id AND f.tenant_id = p_tenant_id
            WHERE i.tenant_id = p_tenant_id AND i.playlist_id = p.id
        ), '[]'::jsonb)
    ) END
    FROM cbos.display_playlist AS p
    WHERE p.tenant_id = p_tenant_id AND p.id = p_playlist_id
$$;

-- 管理端列出全部轮播配置
CREATE OR REPLACE FUNCTION public.display_playlist_admin_list(
    p_tenant_id bigint
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(
        public.display_playlist_admin_get(p_tenant_id, p.id) ORDER BY p.id
    ), '[]'::jsonb)
    FROM cbos.display_playlist AS p
    WHERE p.tenant_id = p_tenant_id
$$;

-- 管理端保存轮播配置并全量替换播放项
CREATE OR REPLACE FUNCTION public.display_playlist_save(
    p_tenant_id bigint,
    p_playlist_id bigint,
    p_store_id bigint,
    p_name text,
    p_play_mode text,
    p_transition text,
    p_interval_seconds integer,
    p_is_enabled boolean,
    p_file_ids bigint[]
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id bigint;
    v_file_id bigint;
    v_order integer := 0;
BEGIN
    IF p_name IS NULL OR char_length(btrim(p_name)) = 0 OR char_length(p_name) > 128 THEN
        RAISE EXCEPTION 'INVALID_PLAYLIST_NAME';
    END IF;
    IF p_play_mode NOT IN ('ORDER', 'RANDOM') THEN
        RAISE EXCEPTION 'INVALID_PLAY_MODE';
    END IF;
    IF p_transition NOT IN ('FADE', 'SLIDE', 'NONE') THEN
        RAISE EXCEPTION 'INVALID_TRANSITION';
    END IF;
    IF p_interval_seconds < 1 OR p_interval_seconds > 120 THEN
        RAISE EXCEPTION 'INVALID_INTERVAL';
    END IF;

    IF p_playlist_id IS NULL THEN
        INSERT INTO cbos.display_playlist (tenant_id, store_id, name, play_mode, transition, interval_seconds, is_enabled)
        VALUES (p_tenant_id, p_store_id, btrim(p_name), p_play_mode, p_transition, p_interval_seconds, p_is_enabled)
        RETURNING id INTO v_id;
    ELSE
        UPDATE cbos.display_playlist
        SET store_id = p_store_id,
            name = btrim(p_name),
            play_mode = p_play_mode,
            transition = p_transition,
            interval_seconds = p_interval_seconds,
            is_enabled = p_is_enabled,
            updated_at = NOW()
        WHERE id = p_playlist_id AND tenant_id = p_tenant_id
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
            RAISE EXCEPTION 'PLAYLIST_NOT_FOUND';
        END IF;
    END IF;

    DELETE FROM cbos.display_playlist_item
    WHERE tenant_id = p_tenant_id AND playlist_id = v_id;

    FOREACH v_file_id IN ARRAY COALESCE(p_file_ids, '{}'::bigint[]) LOOP
        IF NOT EXISTS (
            SELECT 1 FROM cbos.file AS f
            WHERE f.id = v_file_id AND f.tenant_id = p_tenant_id AND f.file_url ~ '^https?://'
        ) THEN
            RAISE EXCEPTION 'PLAYLIST_FILE_NOT_FOUND';
        END IF;
        INSERT INTO cbos.display_playlist_item (tenant_id, playlist_id, file_id, sort_order)
        VALUES (p_tenant_id, v_id, v_file_id, v_order);
        v_order := v_order + 1;
    END LOOP;

    RETURN public.display_playlist_admin_get(p_tenant_id, v_id);
END;
$$;

-- 管理端删除轮播配置
CREATE OR REPLACE FUNCTION public.display_playlist_delete(
    p_tenant_id bigint,
    p_playlist_id bigint
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_deleted integer;
BEGIN
    DELETE FROM cbos.display_playlist
    WHERE tenant_id = p_tenant_id AND id = p_playlist_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted > 0;
END;
$$;

-- 匿名播放端读取：门店配置优先（p_store_id 传 0 表示仅全局），回退全局配置；仅返回白名单媒体字段
CREATE OR REPLACE FUNCTION public.display_playlist_public_get(
    p_tenant_id bigint,
    p_store_id bigint
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT CASE WHEN p.id IS NULL THEN NULL::jsonb ELSE jsonb_build_object(
        'playMode', p.play_mode,
        'transition', p.transition,
        'intervalSeconds', p.interval_seconds,
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'url', f.file_url,
                'mimeType', f.mime_type,
                'sortOrder', i.sort_order
            ) ORDER BY i.sort_order, i.id)
            FROM cbos.display_playlist_item AS i
            JOIN cbos.file AS f
              ON f.id = i.file_id AND f.tenant_id = p_tenant_id
            WHERE i.tenant_id = p_tenant_id AND i.playlist_id = p.id
              AND f.file_url ~ '^https?://'
              AND f.mime_type IN ('image/jpeg', 'image/png', 'image/gif', 'image/bmp', 'image/webp', 'video/mp4', 'video/webm', 'video/ogg')
        ), '[]'::jsonb)
    ) END
    FROM cbos.display_playlist AS p
    WHERE p.tenant_id = p_tenant_id
      AND p.is_enabled = TRUE
      AND (p.store_id = p_store_id OR p.store_id IS NULL)
    ORDER BY (p.store_id IS NULL) ASC, p.id DESC
    LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.display_playlist_admin_get(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.display_playlist_admin_list(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.display_playlist_save(bigint, bigint, bigint, text, text, text, integer, boolean, bigint[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.display_playlist_delete(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.display_playlist_public_get(bigint, bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.display_playlist_admin_get(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.display_playlist_admin_list(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.display_playlist_save(bigint, bigint, bigint, text, text, text, integer, boolean, bigint[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.display_playlist_delete(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.display_playlist_public_get(bigint, bigint) TO service_role;
