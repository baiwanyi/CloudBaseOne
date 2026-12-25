-- 0004+0005：内容域表与行级隔离（新环境首次创建，无需 DROP POLICY）
CREATE TABLE IF NOT EXISTS cms.posts (
    id BIGSERIAL PRIMARY KEY, tenant_id TEXT NOT NULL, post_type TEXT NOT NULL DEFAULT 'post',
    slug TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', content TEXT NOT NULL DEFAULT '',
    excerpt TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft', visibility TEXT NOT NULL DEFAULT 'public',
    parent_id BIGINT NULL, author_uid TEXT NULL, published_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_cms_posts_slug UNIQUE (tenant_id, post_type, slug)
);
CREATE INDEX IF NOT EXISTS idx_cms_posts_list ON cms.posts (tenant_id, post_type, status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_cms_posts_parent ON cms.posts (tenant_id, parent_id);
CREATE TABLE IF NOT EXISTS cms.postmeta (
    id BIGSERIAL PRIMARY KEY, tenant_id TEXT NOT NULL, post_id BIGINT NOT NULL, meta_key TEXT NOT NULL,
    meta_value TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_cms_postmeta UNIQUE (tenant_id, post_id, meta_key),
    CONSTRAINT fk_cms_postmeta_post FOREIGN KEY (post_id) REFERENCES cms.posts (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_cms_postmeta_post ON cms.postmeta (tenant_id, post_id);
CREATE TABLE IF NOT EXISTS cms.terms (
    id BIGSERIAL PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_cms_terms_slug UNIQUE (tenant_id, slug)
);
CREATE TABLE IF NOT EXISTS cms.term_taxonomy (
    id BIGSERIAL PRIMARY KEY, tenant_id TEXT NOT NULL, term_id BIGINT NOT NULL,
    taxonomy TEXT NOT NULL DEFAULT 'category', description TEXT NOT NULL DEFAULT '', parent_id BIGINT NULL,
    count INTEGER NOT NULL DEFAULT 0, CONSTRAINT uq_cms_term_taxonomy UNIQUE (tenant_id, term_id, taxonomy),
    CONSTRAINT fk_cms_term_taxonomy_term FOREIGN KEY (term_id) REFERENCES cms.terms (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_cms_term_taxonomy_kind ON cms.term_taxonomy (tenant_id, taxonomy, parent_id);
CREATE TABLE IF NOT EXISTS cms.term_relationships (
    tenant_id TEXT NOT NULL, post_id BIGINT NOT NULL, term_taxonomy_id BIGINT NOT NULL,
    PRIMARY KEY (tenant_id, post_id, term_taxonomy_id),
    CONSTRAINT fk_cms_term_rel_post FOREIGN KEY (post_id) REFERENCES cms.posts (id) ON DELETE CASCADE,
    CONSTRAINT fk_cms_term_rel_tax FOREIGN KEY (term_taxonomy_id) REFERENCES cms.term_taxonomy (id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS cms.termmeta (
    id BIGSERIAL PRIMARY KEY, tenant_id TEXT NOT NULL, term_id BIGINT NOT NULL, meta_key TEXT NOT NULL,
    meta_value TEXT NOT NULL DEFAULT '', CONSTRAINT uq_cms_termmeta UNIQUE (tenant_id, term_id, meta_key),
    CONSTRAINT fk_cms_termmeta_term FOREIGN KEY (term_id) REFERENCES cms.terms (id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS cms.usermeta (
    id BIGSERIAL PRIMARY KEY, tenant_id TEXT NOT NULL, uid TEXT NOT NULL, meta_key TEXT NOT NULL,
    meta_value TEXT NOT NULL DEFAULT '', CONSTRAINT uq_cms_usermeta UNIQUE (tenant_id, uid, meta_key)
);
CREATE INDEX IF NOT EXISTS idx_cms_usermeta_uid ON cms.usermeta (tenant_id, uid);
CREATE TABLE IF NOT EXISTS cms.options (
    tenant_id TEXT NOT NULL, option_key TEXT NOT NULL, option_value TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (tenant_id, option_key)
);
CREATE TABLE IF NOT EXISTS cms.uploads (
    id BIGSERIAL PRIMARY KEY, tenant_id TEXT NOT NULL, file_key TEXT NOT NULL, url TEXT NOT NULL DEFAULT '',
    mime_type TEXT NOT NULL DEFAULT '', size_bytes BIGINT NOT NULL DEFAULT 0, width INTEGER NOT NULL DEFAULT 0,
    height INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL DEFAULT '', uploaded_by TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), CONSTRAINT uq_cms_uploads_key UNIQUE (tenant_id, file_key)
);
CREATE TABLE IF NOT EXISTS cms.uploadmeta (
    id BIGSERIAL PRIMARY KEY, tenant_id TEXT NOT NULL, upload_id BIGINT NOT NULL, meta_key TEXT NOT NULL,
    meta_value TEXT NOT NULL DEFAULT '', CONSTRAINT uq_cms_uploadmeta UNIQUE (tenant_id, upload_id, meta_key),
    CONSTRAINT fk_cms_uploadmeta_upload FOREIGN KEY (upload_id) REFERENCES cms.uploads (id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS cms_audit_log (
    id BIGSERIAL PRIMARY KEY, tenant_id TEXT NOT NULL, action TEXT NOT NULL, actor_uid TEXT NULL,
    resource_type TEXT NOT NULL DEFAULT '', resource_id TEXT NOT NULL DEFAULT '',
    detail JSONB NOT NULL DEFAULT '{}'::jsonb, client_ip TEXT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cms_audit_tenant ON cms_audit_log (tenant_id, created_at DESC);
CREATE TABLE IF NOT EXISTS cms_webhook_outbox (
    id BIGSERIAL PRIMARY KEY, tenant_id TEXT NOT NULL, event_type TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb, target_url TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0, next_retry_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cms_webhook_pending ON cms_webhook_outbox (tenant_id, status, next_retry_at);