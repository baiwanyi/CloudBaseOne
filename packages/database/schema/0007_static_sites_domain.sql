-- ============================================================================
-- 0012_static_sites_domain：静态站点域表（站点、模板、生成、页面清单与内容关联）
--
-- 建模约定：全部业务表带 tenant_id 并按租户启用强制 RLS；内容权威源为 cbos.posts，
-- 本域仅冗余 public_id 与生成路径，不复制正文；生成快照与预览快照存私有桶。
-- 幂等与安全：全部 IF NOT EXISTS；RLS 策略以 DROP POLICY IF EXISTS 后重建。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.static_sites (
    id                 BIGSERIAL PRIMARY KEY,
    tenant_id          BIGINT NOT NULL,
    slug               TEXT NOT NULL,
    name               TEXT NOT NULL,
    description        TEXT,
    status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
    bucket             TEXT NOT NULL,
    private_bucket     TEXT NOT NULL,
    domain             TEXT,
    domain_status      TEXT NOT NULL DEFAULT 'pending',
    cdn_domain         TEXT,
    settings           JSONB NOT NULL DEFAULT '{}'::jsonb,
    active_template_id BIGINT,
    current_build_id   BIGINT,
    created_by         TEXT NOT NULL DEFAULT 'system',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at         TIMESTAMPTZ,
    CONSTRAINT uq_static_sites_slug UNIQUE (tenant_id, slug),
    CONSTRAINT ck_static_sites_slug CHECK (slug ~ '^[a-z][a-z0-9-]{1,30}$')
);

-- 单站点模型：每租户至多一个 active 站点
CREATE UNIQUE INDEX IF NOT EXISTS uq_static_sites_tenant_active
    ON cbos.static_sites (tenant_id)
    WHERE status = 'active';

CREATE TABLE IF NOT EXISTS cbos.static_site_templates (
    id               BIGSERIAL PRIMARY KEY,
    tenant_id        BIGINT NOT NULL,
    site_id          BIGINT NOT NULL REFERENCES cbos.static_sites(id) ON DELETE CASCADE,
    name             TEXT NOT NULL,
    version          TEXT NOT NULL,
    package_key      TEXT NOT NULL,
    checksum         TEXT NOT NULL,
    manifest         JSONB NOT NULL DEFAULT '{}'::jsonb,
    published_prefix TEXT,
    published_files  JSONB NOT NULL DEFAULT '[]'::jsonb,
    status           TEXT NOT NULL DEFAULT 'inactive'
        CHECK (status IN ('inactive', 'active', 'superseded', 'deleted')),
    created_by       TEXT NOT NULL DEFAULT 'system',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    activated_at     TIMESTAMPTZ,
    CONSTRAINT uq_static_site_templates_version UNIQUE (site_id, name, version)
);
CREATE INDEX IF NOT EXISTS idx_static_site_templates_site ON cbos.static_site_templates (tenant_id, site_id, status);

CREATE TABLE IF NOT EXISTS cbos.static_site_builds (
    id                 BIGSERIAL PRIMARY KEY,
    tenant_id          BIGINT NOT NULL,
    site_id            BIGINT NOT NULL REFERENCES cbos.static_sites(id) ON DELETE CASCADE,
    status             TEXT NOT NULL DEFAULT 'generating'
        CHECK (status IN ('generating', 'previewed', 'publishing', 'published',
                          'failed', 'needs_manual_recovery', 'superseded')),
    source             TEXT NOT NULL DEFAULT 'generate' CHECK (source IN ('generate', 'rollback')),
    source_build_id    BIGINT,
    template_id        BIGINT REFERENCES cbos.static_site_templates(id) ON DELETE SET NULL,
    settings_snapshot  JSONB NOT NULL DEFAULT '{}'::jsonb,
    snapshot_prefix    TEXT NOT NULL,
    preview_prefix     TEXT,
    page_count         INTEGER NOT NULL DEFAULT 0,
    total_bytes        BIGINT NOT NULL DEFAULT 0,
    diff_summary       JSONB,
    error_code         TEXT,
    error_message      TEXT,
    created_by         TEXT NOT NULL DEFAULT 'system',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_static_site_builds_site ON cbos.static_site_builds (tenant_id, site_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_static_site_builds_active
    ON cbos.static_site_builds (tenant_id, site_id)
    WHERE status IN ('generating', 'previewed', 'publishing');

CREATE TABLE IF NOT EXISTS cbos.static_site_build_pages (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    build_id    BIGINT NOT NULL REFERENCES cbos.static_site_builds(id) ON DELETE CASCADE,
    path        TEXT NOT NULL,
    object_key  TEXT NOT NULL,
    size_bytes  INTEGER NOT NULL DEFAULT 0,
    checksum    TEXT NOT NULL DEFAULT '',
    source      TEXT NOT NULL DEFAULT 'generated' CHECK (source IN ('generated', 'uploaded')),
    content_id  BIGINT,
    CONSTRAINT uq_static_site_build_pages_path UNIQUE (build_id, path)
);
CREATE INDEX IF NOT EXISTS idx_static_site_build_pages_key ON cbos.static_site_build_pages (build_id, object_key);

CREATE TABLE IF NOT EXISTS cbos.static_site_contents (
    id                  BIGSERIAL PRIMARY KEY,
    tenant_id           BIGINT NOT NULL,
    site_id             BIGINT NOT NULL REFERENCES cbos.static_sites(id) ON DELETE CASCADE,
    post_id             BIGINT NOT NULL REFERENCES cbos.posts(id) ON DELETE CASCADE,
    public_id           TEXT NOT NULL,
    content_type        TEXT NOT NULL CHECK (content_type IN ('post', 'page')),
    mode                TEXT NOT NULL DEFAULT 'template' CHECK (mode IN ('template', 'upload')),
    status              TEXT NOT NULL DEFAULT 'linked'
        CHECK (status IN ('linked', 'published', 'failed', 'unpublished', 'stale')),
    path                TEXT,
    object_key          TEXT,
    rendered_hash       TEXT,
    rendered_files      JSONB NOT NULL DEFAULT '[]'::jsonb,
    source_package_key  TEXT,
    error_code          TEXT,
    error_message       TEXT,
    rendered_by         TEXT,
    rendered_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_static_site_contents_post UNIQUE (site_id, post_id),
    CONSTRAINT uq_static_site_contents_path UNIQUE (site_id, path)
);
CREATE INDEX IF NOT EXISTS idx_static_site_contents_status
    ON cbos.static_site_contents (tenant_id, site_id, status, updated_at DESC);

-- 租户隔离：本域全部表按 tenant_id 强制行级安全
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'static_sites', 'static_site_templates', 'static_site_builds',
        'static_site_build_pages', 'static_site_contents'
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
