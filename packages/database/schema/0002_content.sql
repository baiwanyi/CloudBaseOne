-- ============================================================================
-- 0002_content：内容主表、RLS、内容 RPC 与内容类型注册表最终态
-- 归纳来源：0002_content_domain、0003_content_rls、0005_content_rpc、0036_post_type_registry
-- 约束：按文件名升序执行；租户归属表启用 FORCE RLS，RPC 为 SECURITY DEFINER 且仅授 service_role；
--       业务查询一律参数化，禁止 SQL 拼接，tenant_id 由云函数按登录会话推导。
-- ============================================================================

-- ============================================================================
-- 0002_content_domain：内容能力 PostgreSQL 表（WordPress 风格 + 多租户）
--
-- 建表顺序：posts → 元数据/术语/关系 → 上传与治理；所有核心表带 tenant_id。
-- 内容模型：posts 统一承载文章、页面与修订；postmeta/termmeta/usermeta 存扩展字段。
-- 公开边界：仅 status=published 且 visibility=public 的内容可被公开读取，由 RPC 强制过滤。
-- 幂等与安全：全部 IF NOT EXISTS；DDL 不含用户输入，业务查询一律参数化。
-- ============================================================================

-- 内容主体：文章、页面、修订统一存储
CREATE TABLE IF NOT EXISTS cbos.posts (
    id           BIGSERIAL PRIMARY KEY,
    public_id    TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    tenant_id    BIGINT NOT NULL,
    post_type    TEXT NOT NULL DEFAULT 'post',
    slug         TEXT NOT NULL,
    title        TEXT NOT NULL DEFAULT '',
    content      TEXT NOT NULL DEFAULT '',
    excerpt      TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'draft',
    visibility   TEXT NOT NULL DEFAULT 'public',
    parent_id    BIGINT NULL,
    author_uid   TEXT NULL,
    published_at TIMESTAMPTZ NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_cbos_posts_slug UNIQUE (tenant_id, post_type, slug)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cbos_posts_public_id ON cbos.posts (public_id);
CREATE INDEX IF NOT EXISTS idx_cbos_posts_list ON cbos.posts (tenant_id, post_type, status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_cbos_posts_parent ON cbos.posts (tenant_id, parent_id);

-- 内容扩展字段
CREATE TABLE IF NOT EXISTS cbos.postmeta (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    post_id    BIGINT NOT NULL,
    meta_key   TEXT NOT NULL,
    meta_value TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_cbos_postmeta UNIQUE (tenant_id, post_id, meta_key),
    CONSTRAINT fk_cbos_postmeta_post FOREIGN KEY (post_id) REFERENCES cbos.posts (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_cbos_postmeta_post ON cbos.postmeta (tenant_id, post_id);

-- 术语本体：分类、标签、分组
CREATE TABLE IF NOT EXISTS cbos.terms (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    name       TEXT NOT NULL,
    slug       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_cbos_terms_slug UNIQUE (tenant_id, slug)
);

-- 分类法：层级、描述与计数
CREATE TABLE IF NOT EXISTS cbos.term_taxonomy (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    term_id     BIGINT NOT NULL,
    taxonomy    TEXT NOT NULL DEFAULT 'category',
    description TEXT NOT NULL DEFAULT '',
    thumbnail   TEXT NOT NULL DEFAULT '',
    parent_id   BIGINT NULL,
    count       INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT uq_cbos_term_taxonomy UNIQUE (tenant_id, term_id, taxonomy),
    CONSTRAINT fk_cbos_term_taxonomy_term FOREIGN KEY (term_id) REFERENCES cbos.terms (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_cbos_term_taxonomy_kind ON cbos.term_taxonomy (tenant_id, taxonomy, parent_id);

-- 内容与术语关系
CREATE TABLE IF NOT EXISTS cbos.term_relationships (
    tenant_id       BIGINT NOT NULL,
    post_id         BIGINT NOT NULL,
    term_taxonomy_id BIGINT NOT NULL,
    PRIMARY KEY (tenant_id, post_id, term_taxonomy_id),
    CONSTRAINT fk_cbos_term_rel_post FOREIGN KEY (post_id) REFERENCES cbos.posts (id) ON DELETE CASCADE,
    CONSTRAINT fk_cbos_term_rel_tax FOREIGN KEY (term_taxonomy_id) REFERENCES cbos.term_taxonomy (id) ON DELETE CASCADE
);

-- 术语扩展字段
CREATE TABLE IF NOT EXISTS cbos.termmeta (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    term_id    BIGINT NOT NULL,
    meta_key   TEXT NOT NULL,
    meta_value TEXT NOT NULL DEFAULT '',
    CONSTRAINT uq_cbos_termmeta UNIQUE (tenant_id, term_id, meta_key),
    CONSTRAINT fk_cbos_termmeta_term FOREIGN KEY (term_id) REFERENCES cbos.terms (id) ON DELETE CASCADE
);

-- 站点设置：与 Options 文档库互补，供关系型侧配置读取
CREATE TABLE IF NOT EXISTS cbos.options (
    tenant_id    BIGINT NOT NULL,
    option_key   TEXT NOT NULL,
    option_value TEXT NOT NULL DEFAULT '',
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, option_key)
);

-- 评论内容治理：敏感词库按文本包含匹配分级拦截
CREATE TABLE IF NOT EXISTS cbos.sensitive_word (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    word       TEXT NOT NULL,
    level      TEXT NOT NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_sensitive_word UNIQUE (tenant_id, word),
    CONSTRAINT ck_sensitive_word CHECK (
        char_length(btrim(word)) BETWEEN 1 AND 64 AND level IN ('BLOCK', 'REVIEW') AND status IN (0, 1)
    )
);
CREATE INDEX IF NOT EXISTS idx_sensitive_word_active ON cbos.sensitive_word (tenant_id, status, level);

-- 治理：审计日志与 webhook 投递队列
CREATE TABLE IF NOT EXISTS cbos_audit_log (
    id            BIGSERIAL PRIMARY KEY,
    tenant_id     BIGINT NOT NULL,
    action        TEXT NOT NULL,
    actor_uid     TEXT NULL,
    resource_type TEXT NOT NULL DEFAULT '',
    resource_id   TEXT NOT NULL DEFAULT '',
    detail        JSONB NOT NULL DEFAULT '{}'::jsonb,
    client_ip     TEXT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cbos_audit_tenant ON cbos_audit_log (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos_webhook_outbox (
    id            BIGSERIAL PRIMARY KEY,
    tenant_id     BIGINT NOT NULL,
    event_type    TEXT NOT NULL,
    payload       JSONB NOT NULL DEFAULT '{}'::jsonb,
    target_url    TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'pending',
    attempts      INTEGER NOT NULL DEFAULT 0,
    next_retry_at TIMESTAMPTZ NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cbos_webhook_pending ON cbos_webhook_outbox (tenant_id, status, next_retry_at);

-- ============================================================================
-- 0003_content_rls：内容域行级隔离策略
--
-- 租户上下文：由链接角色通过 current_setting('app.current_tenant', true)::bigint 注入；未注入时无可见行。
-- 策略口径：全部核心表按 tenant_id 隔离；公开读经 SECURITY DEFINER RPC 强制过滤状态与可见性。
-- 服务角色：RPC 以 SECURITY DEFINER 运行并撤销 PUBLIC 执行权，绕过 RLS 仅在受控函数内发生。
-- 幂等：策略以 DROP POLICY IF EXISTS 后重建，可重复执行。
-- ============================================================================

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'posts', 'postmeta', 'terms', 'term_taxonomy', 'term_relationships',
        'termmeta', 'options', 'sensitive_word'
    ] LOOP
        EXECUTE format('ALTER TABLE cbos.%I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON cbos.%I', tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON cbos.%I USING (tenant_id = current_setting(''app.current_tenant'', true)::bigint) '
            || 'WITH CHECK (tenant_id = current_setting(''app.current_tenant'', true)::bigint)',
            tbl
        );
    END LOOP;
END $$;

ALTER TABLE cbos_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos_audit_log FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos_audit_log;
CREATE POLICY tenant_isolation ON cbos_audit_log
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

ALTER TABLE cbos_webhook_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos_webhook_outbox FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos_webhook_outbox;
CREATE POLICY tenant_isolation ON cbos_webhook_outbox
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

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
    p_tenant_id bigint,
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
CREATE OR REPLACE FUNCTION public.content_public_detail(p_tenant_id bigint, p_post_type text, p_slug text)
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
    p_tenant_id bigint,
    p_post_type text,
    p_status text,
    p_limit integer,
    p_offset integer,
    p_keyword text DEFAULT '',
    p_category_id bigint DEFAULT 0,
    p_sort text DEFAULT 'time_desc'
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
                SELECT jsonb_agg(
                    item ORDER BY
                        CASE WHEN p_sort = 'title_asc' THEN item->>'title' END ASC NULLS LAST,
                        CASE WHEN p_sort = 'title_desc' THEN item->>'title' END DESC NULLS LAST,
                        CASE WHEN p_sort = 'time_asc' THEN item->>'publishedAt' END ASC NULLS LAST,
                        CASE WHEN p_sort = 'time_desc' THEN item->>'publishedAt' END DESC NULLS LAST,
                        item->>'updatedAt' DESC,
                        (item->>'id')::bigint DESC
                )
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
                        'categories', COALESCE(
                            (
                                SELECT jsonb_agg(t.name ORDER BY t.name)
                                FROM cbos.term_relationships AS tr
                                JOIN cbos.term_taxonomy AS tt
                                  ON tt.tenant_id = tr.tenant_id
                                 AND tt.id = tr.term_taxonomy_id
                                JOIN cbos.terms AS t
                                  ON t.tenant_id = tt.tenant_id
                                 AND t.id = tt.term_id
                                WHERE tr.tenant_id = p.tenant_id
                                  AND tr.post_id = p.id
                                  AND tt.taxonomy = 'category'
                            ),
                            '[]'::jsonb
                        ),
                        'publishedAt', CASE
                            WHEN p.published_at IS NULL THEN NULL
                            ELSE to_char(p.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                        END,
                        'updatedAt', to_char(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                    ) AS item
                    FROM cbos.posts AS p
                    WHERE p.tenant_id = p_tenant_id
                      AND p.post_type = p_post_type
                      AND (p_status = '' OR p.status = p_status)
                      AND (
                          btrim(COALESCE(p_keyword, '')) = ''
                          OR position(lower(btrim(p_keyword)) IN lower(p.title)) > 0
                      )
                      AND (
                          COALESCE(p_category_id, 0) <= 0
                          OR EXISTS (
                              SELECT 1
                              FROM cbos.term_relationships AS tr
                              JOIN cbos.term_taxonomy AS tt
                                ON tt.tenant_id = tr.tenant_id
                               AND tt.id = tr.term_taxonomy_id
                              WHERE tr.tenant_id = p_tenant_id
                                AND tr.post_id = p.id
                                AND tt.taxonomy = 'category'
                                AND tt.id = p_category_id
                          )
                      )
                    ORDER BY
                        CASE WHEN p_sort = 'title_asc' THEN p.title END ASC NULLS LAST,
                        CASE WHEN p_sort = 'title_desc' THEN p.title END DESC NULLS LAST,
                        CASE WHEN p_sort = 'time_asc' THEN p.published_at END ASC NULLS LAST,
                        CASE WHEN p_sort = 'time_desc' THEN p.published_at END DESC NULLS LAST,
                        p.updated_at DESC,
                        p.id DESC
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
              AND (
                  btrim(COALESCE(p_keyword, '')) = ''
                  OR position(lower(btrim(p_keyword)) IN lower(p.title)) > 0
              )
              AND (
                  COALESCE(p_category_id, 0) <= 0
                  OR EXISTS (
                      SELECT 1
                      FROM cbos.term_relationships AS tr
                      JOIN cbos.term_taxonomy AS tt
                        ON tt.tenant_id = tr.tenant_id
                       AND tt.id = tr.term_taxonomy_id
                      WHERE tr.tenant_id = p_tenant_id
                        AND tr.post_id = p.id
                        AND tt.taxonomy = 'category'
                        AND tt.id = p_category_id
                  )
              )
        )
    )
$$;

-- 管理详情：按不可变 public_id 读取单条（含正文与元数据白名单）
CREATE OR REPLACE FUNCTION public.content_admin_get(p_tenant_id bigint, p_public_id text)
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
                ),
                'termIds', COALESCE(
                    (SELECT jsonb_agg(tr.term_taxonomy_id ORDER BY tr.term_taxonomy_id)
                     FROM cbos.term_relationships AS tr
                     WHERE tr.tenant_id = p.tenant_id AND tr.post_id = p.id),
                    '[]'::jsonb
                )
            )
            FROM cbos.posts AS p
            WHERE p.tenant_id = p_tenant_id AND p.public_id = p_public_id
            LIMIT 1
        ),
        'null'::jsonb
    )
$$;

-- 管理写入：新建或更新内容，首次发布时写入 published_at。
-- 分类/标签关联以 p_term_ids（term_taxonomy id 的 JSON 数组）整体替换，只接受 category 与 tag，
-- 并在写入后重算该租户分类/标签计数，删除或过期 id 会被静默丢弃。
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

-- 管理删除：硬删除内容及其级联元数据
CREATE OR REPLACE FUNCTION public.content_admin_delete(p_tenant_id bigint, p_post_id bigint)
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
CREATE OR REPLACE FUNCTION public.content_admin_publish(p_tenant_id bigint, p_post_id bigint, p_status text)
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

-- 分类法列表：按租户读取分类/标签树，支持名称与创建时间升降序
CREATE OR REPLACE FUNCTION public.content_term_list(
    p_tenant_id bigint,
    p_taxonomy text,
    p_sort text DEFAULT 'name_asc'
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY
        CASE WHEN p_sort = 'name_asc' THEN item->>'name' END ASC NULLS LAST,
        CASE WHEN p_sort = 'name_desc' THEN item->>'name' END DESC NULLS LAST,
        CASE WHEN p_sort = 'time_asc' THEN item->>'createdAt' END ASC NULLS LAST,
        CASE WHEN p_sort = 'time_desc' THEN item->>'createdAt' END DESC NULLS LAST,
        item->>'name' ASC,
        (item->>'id')::bigint ASC
    ), '[]'::jsonb)
    FROM (
        SELECT jsonb_build_object(
            'id', tt.id,
            'termId', tt.term_id,
            'name', t.name,
            'slug', t.slug,
            'description', tt.description,
            'thumbnail', tt.thumbnail,
            'parentId', tt.parent_id,
            'count', tt.count,
            'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) AS item
        FROM cbos.term_taxonomy AS tt
        JOIN cbos.terms AS t ON t.id = tt.term_id AND t.tenant_id = tt.tenant_id
        WHERE tt.tenant_id = p_tenant_id AND tt.taxonomy = p_taxonomy
    ) AS listed
$$;

-- 公开分类列表：仅返回有关联内容的分类
CREATE OR REPLACE FUNCTION public.content_term_public_list(p_tenant_id bigint, p_taxonomy text)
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
            'name', t.name,
            'slug', t.slug,
            'description', tt.description,
            'thumbnail', tt.thumbnail,
            'count', tt.count,
            'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) AS item
        FROM cbos.term_taxonomy AS tt
        JOIN cbos.terms AS t ON t.id = tt.term_id AND t.tenant_id = tt.tenant_id
        WHERE tt.tenant_id = p_tenant_id
          AND tt.taxonomy = p_taxonomy
          AND tt.count > 0
    ) AS listed
$$;

-- 分类写入：新建或更新分类本体与分类法行，描述与缩略图写入 term_taxonomy
CREATE OR REPLACE FUNCTION public.content_term_upsert(
    p_tenant_id bigint,
    p_term_id bigint,
    p_taxonomy text,
    p_name text,
    p_slug text,
    p_description text DEFAULT '',
    p_thumbnail text DEFAULT ''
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
        UPDATE cbos.term_taxonomy AS tt SET
            description = COALESCE(p_description, ''),
            thumbnail = COALESCE(p_thumbnail, '')
        WHERE tt.tenant_id = p_tenant_id AND tt.id = p_term_id AND tt.taxonomy = p_taxonomy;
        RETURN jsonb_build_object('id', p_term_id);
    ELSE
        INSERT INTO cbos.terms (tenant_id, name, slug)
        VALUES (p_tenant_id, p_name, p_slug)
        RETURNING id INTO v_term_id;
        INSERT INTO cbos.term_taxonomy (tenant_id, term_id, taxonomy, description, thumbnail)
        VALUES (p_tenant_id, v_term_id, p_taxonomy, COALESCE(p_description, ''), COALESCE(p_thumbnail, ''))
        RETURNING id INTO v_taxonomy_id;
        RETURN jsonb_build_object('id', v_taxonomy_id);
    END IF;
END $$;

-- 分类删除：移除分类法行并在无其他分类法引用时清理孤立术语
CREATE OR REPLACE FUNCTION public.content_term_delete(
    p_tenant_id bigint,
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
-- 菜单读写
-- ----------------------------------------------------------------------------

-- 菜单字段透视：把 postmeta 键值转为菜单列，非法排序值按 0 处理
CREATE OR REPLACE FUNCTION public._menu_rows(p_tenant_id bigint, p_published_only boolean)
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
CREATE OR REPLACE FUNCTION public.content_menu_public_list(p_tenant_id bigint)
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
CREATE OR REPLACE FUNCTION public.content_menu_admin_list(p_tenant_id bigint)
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

-- 敏感词检测：按启用词库做文本包含匹配，命中 BLOCK 直接拒绝、REVIEW 转人工
CREATE OR REPLACE FUNCTION public.sensitive_word_check(p_tenant_id bigint, p_text text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_text TEXT := COALESCE(p_text, '');
    v_hits JSONB;
    v_level TEXT := 'PASS';
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('word', w.word, 'level', w.level) ORDER BY w.id), '[]'::jsonb)
      INTO v_hits
      FROM (
          SELECT word, level, id FROM cbos.sensitive_word
          WHERE tenant_id = p_tenant_id AND status = 1 AND char_length(v_text) > 0
            AND strpos(v_text, word) > 0
          ORDER BY id LIMIT 20
      ) AS w;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_hits) AS h WHERE h->>'level' = 'BLOCK') THEN
        v_level := 'BLOCK';
    ELSIF jsonb_array_length(v_hits) > 0 THEN
        v_level := 'REVIEW';
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('level', v_level, 'hits', v_hits));
END;
$$;

-- 小程序静态页原文：按页面 slug 读取已发布 page，返回标题、正文与版本标识
CREATE OR REPLACE FUNCTION public.miniprogram_content_source(
    p_tenant_id bigint,
    p_kind text,
    p_key text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_post cbos.posts%ROWTYPE;
BEGIN
    IF p_kind IS DISTINCT FROM 'page' THEN
        RETURN NULL;
    END IF;
    SELECT * INTO v_post FROM cbos.posts
    WHERE tenant_id = p_tenant_id AND post_type = 'page' AND slug = p_key AND status = 'published';
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    RETURN jsonb_build_object(
        'postId', v_post.id,
        'title', v_post.title,
        'content', v_post.content,
        'version', md5(v_post.updated_at::text)
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 执行权限收口
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.content_public_list(bigint, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_public_detail(bigint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer, text, bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_get(bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_delete(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_admin_publish(bigint, bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_term_list(bigint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_term_public_list(bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_term_upsert(bigint, bigint, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_term_delete(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._menu_rows(bigint, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_public_list(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_admin_list(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sensitive_word_check(bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.miniprogram_content_source(bigint, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.content_public_list(bigint, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_public_detail(bigint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer, text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_get(bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text, jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_delete(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_admin_publish(bigint, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_term_list(bigint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_term_public_list(bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_term_upsert(bigint, bigint, text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_term_delete(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public._menu_rows(bigint, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_public_list(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_admin_list(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.sensitive_word_check(bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.miniprogram_content_source(bigint, text, text) TO service_role;

-- ============================================================================
-- 0036_post_type_registry：自定义内容类型运行时注册表
-- 复用约定：业务模块在模块 SQL 中幂等写入定义 JSON；内容云函数经 post_type_list RPC 读取，
--           与内置 post/page/menu/revision 注册表合并后供管理端与公开端下发。
-- 安全：表启用 ENABLE + FORCE RLS 按 tenant_id 隔离；函数 SECURITY DEFINER + 固定 search_path，
--       撤销 PUBLIC 仅授 service_role；定义 JSONB 只含展示与能力声明，不含脚本或敏感数据。
-- 幂等：CREATE TABLE IF NOT EXISTS / CREATE POLICY 先 DROP 后建 / CREATE OR REPLACE FUNCTION。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.post_type (
    tenant_id    BIGINT NOT NULL,
    type_key     TEXT NOT NULL,
    definition   JSONB NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, type_key),
    CONSTRAINT ck_post_type_key CHECK (type_key ~ '^[a-z][a-z0-9_]{0,63}$'),
    CONSTRAINT ck_post_type_definition CHECK (jsonb_typeof(definition) = 'object')
);

ALTER TABLE cbos.post_type ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.post_type FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos.post_type;
CREATE POLICY tenant_isolation ON cbos.post_type
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

CREATE OR REPLACE FUNCTION public.post_type_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(definition ORDER BY type_key), '[]'::jsonb)
    FROM cbos.post_type
    WHERE tenant_id = p_tenant_id;
$$;

REVOKE ALL ON FUNCTION public.post_type_list(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.post_type_list(bigint) TO service_role;
