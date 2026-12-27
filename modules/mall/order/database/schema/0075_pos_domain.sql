-- ============================================================================
-- 0075_pos_domain：收银台折扣权限配置与超限二次授权
-- 约定：单品/整单折扣与抹零上限按 (tenant_id, store_id, role_code) 服务端配置；
--       超限请求需店主二次授权，申请人与授权人不得同账号，授权记录留存请求摘要。
-- 安全：两表启用 ENABLE + FORCE RLS 与 tenant_isolation；折扣不可由前端自行生效。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.pos_discount_policy (
    id                      BIGSERIAL PRIMARY KEY,
    tenant_id               BIGINT NOT NULL,
    store_id                BIGINT NULL,
    role_code               TEXT NOT NULL,
    max_item_discount_milli INTEGER NOT NULL DEFAULT 0,
    max_order_discount_milli INTEGER NOT NULL DEFAULT 0,
    max_round_cents         INTEGER NOT NULL DEFAULT 0,
    status                  SMALLINT NOT NULL DEFAULT 1,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_pos_discount_policy UNIQUE (tenant_id, store_id, role_code),
    CONSTRAINT ck_pos_discount_policy CHECK (
        role_code IN ('platform_admin', 'tenant_owner', 'store_manager', 'cashier', 'finance', 'support')
        AND max_item_discount_milli BETWEEN 0 AND 1000
        AND max_order_discount_milli BETWEEN 0 AND 1000
        AND max_round_cents BETWEEN 0 AND 99 AND status IN (0, 1)
    )
);
CREATE INDEX IF NOT EXISTS idx_pos_policy_lookup ON cbos.pos_discount_policy (tenant_id, store_id, role_code, status);

CREATE TABLE IF NOT EXISTS cbos.pos_second_authorization (
    id             BIGSERIAL PRIMARY KEY,
    tenant_id      BIGINT NOT NULL,
    order_no       TEXT NOT NULL,
    requested_by   TEXT NOT NULL,
    authorized_by  TEXT NULL,
    payload_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
    status         SMALLINT NOT NULL DEFAULT 0,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at    TIMESTAMPTZ NULL,
    CONSTRAINT uq_pos_second_auth_no UNIQUE (tenant_id, order_no),
    CONSTRAINT ck_pos_second_auth CHECK (
        order_no <> '' AND char_length(order_no) <= 64 AND status IN (0, 1, 2)
        AND (authorized_by IS NULL OR authorized_by <> requested_by)
    )
);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['pos_discount_policy', 'pos_second_authorization'] LOOP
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
