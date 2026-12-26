-- ============================================================================
-- 0054_operations_domain：运营位、档位广告、公告与小程序首页模块注册表
-- 约定：广告按订阅档位服务端注入，tier=ALL 表示全档位可见；小程序模块与公告按启用状态与排序下发。
-- 安全：四表启用 ENABLE + FORCE RLS 与 tenant_isolation；客户端不传档位，由服务端按租户套餐判定。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.ad_slot (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    code       TEXT NOT NULL,
    name       TEXT NOT NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_ad_slot UNIQUE (tenant_id, code),
    CONSTRAINT ck_ad_slot CHECK (code ~ '^[A-Za-z0-9_-]{2,32}$' AND name <> '' AND char_length(name) <= 64 AND status IN (0, 1))
);

CREATE TABLE IF NOT EXISTS cbos.ad_material (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    slot_id    BIGINT NOT NULL REFERENCES cbos.ad_slot (id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    image      TEXT NULL,
    target_url TEXT NULL,
    tier       TEXT NOT NULL DEFAULT 'ALL',
    weight     INTEGER NOT NULL DEFAULT 0,
    start_at   TIMESTAMPTZ NOT NULL,
    end_at     TIMESTAMPTZ NOT NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_ad_material CHECK (
        title <> '' AND char_length(title) <= 128
        AND tier IN ('ALL', 'FREE', 'PERSONAL', 'STANDARD', 'PRO', 'ENTERPRISE')
        AND weight BETWEEN 0 AND 1000 AND start_at < end_at AND status IN (0, 1)
    )
);
CREATE INDEX IF NOT EXISTS idx_ad_material_slot ON cbos.ad_material (tenant_id, slot_id, status, weight DESC);

CREATE TABLE IF NOT EXISTS cbos.announcement (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    title      TEXT NOT NULL,
    content    TEXT NOT NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    start_at   TIMESTAMPTZ NOT NULL,
    end_at     TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_announcement CHECK (
        title <> '' AND char_length(title) <= 128 AND content <> '' AND char_length(content) <= 4000
        AND start_at < end_at AND status IN (0, 1)
    )
);

CREATE TABLE IF NOT EXISTS cbos.mini_program_item (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    item_type   TEXT NOT NULL,
    title       TEXT NOT NULL,
    image       TEXT NULL,
    target_path TEXT NULL,
    status      SMALLINT NOT NULL DEFAULT 1,
    sort        INTEGER NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_mini_program_item CHECK (
        item_type IN ('BANNER', 'NAV', 'MODULE', 'NOTICE')
        AND title <> '' AND char_length(title) <= 64 AND status IN (0, 1)
    )
);
CREATE INDEX IF NOT EXISTS idx_mini_program_item_sort ON cbos.mini_program_item (tenant_id, status, sort, id);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['ad_slot', 'ad_material', 'announcement', 'mini_program_item'] LOOP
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
