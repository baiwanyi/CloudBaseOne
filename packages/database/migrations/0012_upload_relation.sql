-- ============================================================================
-- 0012_upload_relation：媒体使用关联表、posts 触发器与引用查询函数。
--
-- 说明：关联仅面向 cbos.posts.content 中的图片 URL，按 file_key 精确匹配 cbos.uploads；
--       同步权威下沉到数据库触发器，与 cbos.posts 写入同事务，失败直接回滚。
-- 安全：全部函数固定 search_path，撤销 PUBLIC 执行权，仅授 service_role；触发器函数仅由数据库调用。
-- 幂等：CREATE OR REPLACE / IF NOT EXISTS 可重复执行；触发器先 DROP IF EXISTS 再创建。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.upload_relations (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  TEXT NOT NULL,
    upload_id  BIGINT NOT NULL,
    ref_type   TEXT NOT NULL,
    ref_id     BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_cms_upload_relations UNIQUE (tenant_id, upload_id, ref_type, ref_id),
    CONSTRAINT fk_cms_upload_relations_upload FOREIGN KEY (upload_id) REFERENCES cbos.uploads (id) ON DELETE CASCADE,
    CONSTRAINT fk_cms_upload_relations_post FOREIGN KEY (ref_id) REFERENCES cbos.posts (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cms_upload_relations_ref ON cbos.upload_relations (tenant_id, ref_type, ref_id);
CREATE INDEX IF NOT EXISTS idx_cms_upload_relations_upload ON cbos.upload_relations (tenant_id, upload_id);
CREATE INDEX IF NOT EXISTS idx_cms_uploads_tenant_uploaded_by ON cbos.uploads (tenant_id, uploaded_by);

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

REVOKE ALL ON FUNCTION public.content_upload_relation_sync(text, text, bigint, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_upload_relation_list(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.trigger_post_upload_relations() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.content_upload_relation_sync(text, text, bigint, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_upload_relation_list(text, bigint) TO service_role;
