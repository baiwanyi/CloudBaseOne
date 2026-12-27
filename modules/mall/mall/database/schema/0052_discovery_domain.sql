-- ============================================================================
-- 0052_discovery_domain：内容发现域表（搜索热词 / 收藏 / 浏览历史）
-- 约定：收藏与浏览历史按 (tenant_id, customer_id, ref_type, ref_id) 归属，顾客仅读写本人数据；
--       搜索热词按 (tenant_id, keyword) 聚合热度，不记录顾客身份。
-- 安全：四表启用 ENABLE + FORCE RLS 与 tenant_isolation；公开聚合不暴露个人信息。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.search_hot_word (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    keyword    TEXT NOT NULL,
    heat       BIGINT NOT NULL DEFAULT 1,
    status     SMALLINT NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_search_hot_word UNIQUE (tenant_id, keyword),
    CONSTRAINT ck_search_hot_word CHECK (char_length(btrim(keyword)) BETWEEN 1 AND 64 AND heat >= 0 AND status IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_search_hot_word_rank ON cbos.search_hot_word (tenant_id, status, heat DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS cbos.customer_favorite (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    customer_id BIGINT NOT NULL REFERENCES cbos.customer (id) ON DELETE CASCADE,
    ref_type    TEXT NOT NULL,
    ref_id      BIGINT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_customer_favorite UNIQUE (tenant_id, customer_id, ref_type, ref_id),
    CONSTRAINT ck_customer_favorite_type CHECK (ref_type IN ('SPU', 'POST', 'SCENE'))
);
CREATE INDEX IF NOT EXISTS idx_customer_favorite_owner ON cbos.customer_favorite (tenant_id, customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.customer_view_history (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    customer_id BIGINT NOT NULL REFERENCES cbos.customer (id) ON DELETE CASCADE,
    ref_type    TEXT NOT NULL,
    ref_id      BIGINT NOT NULL,
    viewed_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_customer_view_latest UNIQUE (tenant_id, customer_id, ref_type, ref_id),
    CONSTRAINT ck_customer_view_type CHECK (ref_type IN ('SPU', 'POST', 'SCENE'))
);
CREATE INDEX IF NOT EXISTS idx_customer_view_owner ON cbos.customer_view_history (tenant_id, customer_id, viewed_at DESC);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['search_hot_word', 'customer_favorite', 'customer_view_history'] LOOP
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
