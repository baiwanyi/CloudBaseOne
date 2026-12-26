-- ============================================================================
-- 0071_website_domain：官网内容、套餐、帮助文章、联系留言与档位广告
-- 约定：官网为平台级内容，tenant_id 固定 1；联系留言按 ip_hash 与手机号摘要做分级限流，
--       手机号原文不落明文日志，内容经敏感词检测后入库。
-- 安全：五表启用 ENABLE + FORCE RLS 与 tenant_isolation；联系表单仅暴露提交与聚合读取。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.site_content (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL DEFAULT 1,
    page_key    TEXT NOT NULL,
    section_key TEXT NOT NULL,
    title       TEXT NOT NULL,
    body        TEXT NOT NULL DEFAULT '',
    status      SMALLINT NOT NULL DEFAULT 1,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_site_content UNIQUE (tenant_id, page_key, section_key),
    CONSTRAINT ck_site_content CHECK (
        page_key IN ('HOME', 'PRODUCT', 'PRICING', 'HELP', 'CONTACT', 'TENANT')
        AND section_key ~ '^[A-Za-z0-9_-]{2,32}$' AND title <> '' AND status IN (0, 1)
    )
);

CREATE TABLE IF NOT EXISTS cbos.pricing_plan (
    id                 BIGSERIAL PRIMARY KEY,
    tenant_id          BIGINT NOT NULL DEFAULT 1,
    code               TEXT NOT NULL,
    name               TEXT NOT NULL,
    price_cents_monthly BIGINT NOT NULL,
    mall_sku_limit     INTEGER NOT NULL DEFAULT 0,
    mall_order_limit   INTEGER NOT NULL DEFAULT 0,
    features           JSONB NOT NULL DEFAULT '[]'::jsonb,
    status             SMALLINT NOT NULL DEFAULT 1,
    CONSTRAINT uq_pricing_plan UNIQUE (tenant_id, code),
    CONSTRAINT ck_pricing_plan CHECK (
        code ~ '^[A-Za-z0-9_-]{2,32}$' AND name <> '' AND price_cents_monthly >= 0
        AND mall_sku_limit >= 0 AND mall_order_limit >= 0 AND status IN (0, 1)
    )
);

CREATE TABLE IF NOT EXISTS cbos.help_article (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL DEFAULT 1,
    slug         TEXT NOT NULL,
    title        TEXT NOT NULL,
    content      TEXT NOT NULL,
    category     TEXT NOT NULL DEFAULT 'GUIDE',
    status       SMALLINT NOT NULL DEFAULT 1,
    published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_help_article UNIQUE (tenant_id, slug),
    CONSTRAINT ck_help_article CHECK (
        slug ~ '^[a-z0-9-]{3,64}$' AND title <> '' AND content <> ''
        AND status IN (0, 1)
    )
);

CREATE TABLE IF NOT EXISTS cbos.contact_message (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL DEFAULT 1,
    name        TEXT NOT NULL,
    phone       TEXT NULL,
    email       TEXT NULL,
    content     TEXT NOT NULL,
    ip_hash     TEXT NOT NULL,
    status      SMALLINT NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    handled_at  TIMESTAMPTZ NULL,
    CONSTRAINT ck_contact_message CHECK (
        name <> '' AND char_length(name) <= 64 AND content <> '' AND char_length(content) <= 2000
        AND ip_hash ~ '^[A-Za-z0-9_-]{8,64}$' AND status IN (0, 1)
    )
);
CREATE INDEX IF NOT EXISTS idx_contact_message_rate ON cbos.contact_message (tenant_id, ip_hash, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.ad_slots (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL DEFAULT 1,
    code       TEXT NOT NULL,
    tier       TEXT NOT NULL DEFAULT 'ALL',
    title      TEXT NOT NULL,
    image      TEXT NULL,
    target_url TEXT NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    CONSTRAINT uq_ad_slots UNIQUE (tenant_id, code, tier),
    CONSTRAINT ck_ad_slots CHECK (
        code ~ '^[A-Za-z0-9_-]{2,32}$'
        AND tier IN ('ALL', 'FREE', 'PERSONAL', 'STANDARD', 'PRO', 'ENTERPRISE')
        AND title <> '' AND status IN (0, 1)
    )
);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['site_content', 'pricing_plan', 'help_article', 'contact_message', 'ad_slots'] LOOP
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
