-- ============================================================================
-- 0002_content_domain：内容能力 PostgreSQL 表（WordPress 风格 + 多租户）
--
-- 建表顺序：posts → 元数据/术语/关系 → 上传与治理；所有核心表带 tenant_id。
-- 内容模型：posts 统一承载文章、页面与修订；postmeta/termmeta/usermeta/uploadmeta 存扩展字段。
-- 公开边界：仅 status=published 且 visibility=public 的内容可被公开读取，由 RPC 强制过滤。
-- 幂等与安全：全部 IF NOT EXISTS；DDL 不含用户输入，业务查询一律参数化。
-- ============================================================================

-- 内容主体：文章、页面、修订统一存储
CREATE TABLE IF NOT EXISTS cbos.posts (
    id           BIGSERIAL PRIMARY KEY,
    public_id    TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    tenant_id    TEXT NOT NULL,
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
    tenant_id  TEXT NOT NULL,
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
    tenant_id  TEXT NOT NULL,
    name       TEXT NOT NULL,
    slug       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_cbos_terms_slug UNIQUE (tenant_id, slug)
);

-- 分类法：层级、描述与计数
CREATE TABLE IF NOT EXISTS cbos.term_taxonomy (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   TEXT NOT NULL,
    term_id     BIGINT NOT NULL,
    taxonomy    TEXT NOT NULL DEFAULT 'category',
    description TEXT NOT NULL DEFAULT '',
    parent_id   BIGINT NULL,
    count       INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT uq_cbos_term_taxonomy UNIQUE (tenant_id, term_id, taxonomy),
    CONSTRAINT fk_cbos_term_taxonomy_term FOREIGN KEY (term_id) REFERENCES cbos.terms (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_cbos_term_taxonomy_kind ON cbos.term_taxonomy (tenant_id, taxonomy, parent_id);

-- 内容与术语关系
CREATE TABLE IF NOT EXISTS cbos.term_relationships (
    tenant_id       TEXT NOT NULL,
    post_id         BIGINT NOT NULL,
    term_taxonomy_id BIGINT NOT NULL,
    PRIMARY KEY (tenant_id, post_id, term_taxonomy_id),
    CONSTRAINT fk_cbos_term_rel_post FOREIGN KEY (post_id) REFERENCES cbos.posts (id) ON DELETE CASCADE,
    CONSTRAINT fk_cbos_term_rel_tax FOREIGN KEY (term_taxonomy_id) REFERENCES cbos.term_taxonomy (id) ON DELETE CASCADE
);

-- 术语扩展字段
CREATE TABLE IF NOT EXISTS cbos.termmeta (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  TEXT NOT NULL,
    term_id    BIGINT NOT NULL,
    meta_key   TEXT NOT NULL,
    meta_value TEXT NOT NULL DEFAULT '',
    CONSTRAINT uq_cbos_termmeta UNIQUE (tenant_id, term_id, meta_key),
    CONSTRAINT fk_cbos_termmeta_term FOREIGN KEY (term_id) REFERENCES cbos.terms (id) ON DELETE CASCADE
);

-- 用户扩展属性
CREATE TABLE IF NOT EXISTS cbos.usermeta (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  TEXT NOT NULL,
    uid        TEXT NOT NULL,
    meta_key   TEXT NOT NULL,
    meta_value TEXT NOT NULL DEFAULT '',
    CONSTRAINT uq_cbos_usermeta UNIQUE (tenant_id, uid, meta_key)
);
CREATE INDEX IF NOT EXISTS idx_cbos_usermeta_uid ON cbos.usermeta (tenant_id, uid);

-- 站点设置：与 Options 文档库互补，供关系型侧配置读取
CREATE TABLE IF NOT EXISTS cbos.options (
    tenant_id    TEXT NOT NULL,
    option_key   TEXT NOT NULL,
    option_value TEXT NOT NULL DEFAULT '',
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, option_key)
);

-- 上传文件主表
CREATE TABLE IF NOT EXISTS cbos.uploads (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   TEXT NOT NULL,
    file_key    TEXT NOT NULL,
    url         TEXT NOT NULL DEFAULT '',
    mime_type   TEXT NOT NULL DEFAULT '',
    size_bytes  BIGINT NOT NULL DEFAULT 0,
    width       INTEGER NOT NULL DEFAULT 0,
    height      INTEGER NOT NULL DEFAULT 0,
    title       TEXT NOT NULL DEFAULT '',
    uploaded_by TEXT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_cbos_uploads_key UNIQUE (tenant_id, file_key)
);
CREATE INDEX IF NOT EXISTS idx_cbos_uploads_tenant_uploaded_by ON cbos.uploads (tenant_id, uploaded_by);

-- 上传文件元数据
CREATE TABLE IF NOT EXISTS cbos.uploadmeta (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  TEXT NOT NULL,
    upload_id  BIGINT NOT NULL,
    meta_key   TEXT NOT NULL,
    meta_value TEXT NOT NULL DEFAULT '',
    CONSTRAINT uq_cbos_uploadmeta UNIQUE (tenant_id, upload_id, meta_key),
    CONSTRAINT fk_cbos_uploadmeta_upload FOREIGN KEY (upload_id) REFERENCES cbos.uploads (id) ON DELETE CASCADE
);

-- 正文图片引用关联：按 file_key 精确匹配 cbos.uploads
CREATE TABLE IF NOT EXISTS cbos.upload_relations (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  TEXT NOT NULL,
    upload_id  BIGINT NOT NULL,
    ref_type   TEXT NOT NULL,
    ref_id     BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_cbos_upload_relations UNIQUE (tenant_id, upload_id, ref_type, ref_id),
    CONSTRAINT fk_cbos_upload_relations_upload FOREIGN KEY (upload_id) REFERENCES cbos.uploads (id) ON DELETE CASCADE,
    CONSTRAINT fk_cbos_upload_relations_post FOREIGN KEY (ref_id) REFERENCES cbos.posts (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_cbos_upload_relations_ref ON cbos.upload_relations (tenant_id, ref_type, ref_id);
CREATE INDEX IF NOT EXISTS idx_cbos_upload_relations_upload ON cbos.upload_relations (tenant_id, upload_id);

-- 治理：审计日志与 webhook 投递队列
CREATE TABLE IF NOT EXISTS cbos_audit_log (
    id            BIGSERIAL PRIMARY KEY,
    tenant_id     TEXT NOT NULL,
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
    tenant_id     TEXT NOT NULL,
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
