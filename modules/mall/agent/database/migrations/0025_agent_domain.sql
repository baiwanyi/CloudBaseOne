-- ============================================================================
-- 0025_agent_domain（增量迁移）：代理商体系域表（商品范围）
--
-- 建模约定：按分类/品牌/编码商品配置代理商可见范围与佣金比例，仅通过 ID 弱引用商品主数据。
-- 幂等与安全：全部 IF NOT EXISTS；RLS 策略以 DROP POLICY IF EXISTS 后重建。
-- ============================================================================

-- 代理商商品范围：1=分类 2=品牌 3=编码商品（SPU code），可按范围配置佣金比例
CREATE TABLE IF NOT EXISTS cbos.agent_product_scopes (
    id               BIGSERIAL PRIMARY KEY,
    tenant_id        BIGINT NOT NULL,
    agent_id         BIGINT NOT NULL,
    type             SMALLINT NOT NULL,
    ref_id           BIGINT NULL,
    ref_code         TEXT NULL,
    commission_rate  NUMERIC(5, 4) NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_agent_product_scopes UNIQUE (tenant_id, agent_id, type, ref_code),
    CONSTRAINT ck_agent_product_scopes_type CHECK (type IN (1, 2, 3))
);
CREATE INDEX IF NOT EXISTS idx_agent_product_scopes_agent ON cbos.agent_product_scopes (tenant_id, agent_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_agent_product_scopes_ref
    ON cbos.agent_product_scopes (tenant_id, agent_id, ref_id)
    WHERE type IN (1, 2);


-- 租户隔离：本域全部表按 tenant_id 强制行级安全
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'agent_product_scopes'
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
