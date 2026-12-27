-- ============================================================================
-- 0023_scene_domain（增量迁移）：场景值分销域表（场景商品）
--
-- 建模约定：场景商品独立定价、推荐位与库存，仅通过 spu_id 弱引用商品，不建跨模块外键。
-- 幂等与安全：全部 IF NOT EXISTS；RLS 策略以 DROP POLICY IF EXISTS 后重建。
-- ============================================================================

-- 场景商品：场景值分销的独立定价、推荐位与独立库存
CREATE TABLE IF NOT EXISTS cbos.scene_products (
    id             BIGSERIAL PRIMARY KEY,
    tenant_id      BIGINT NOT NULL,
    scene_id       BIGINT NOT NULL,
    spu_id         BIGINT NOT NULL,
    price_cents    BIGINT NOT NULL DEFAULT 0,
    is_recommend   BOOLEAN NOT NULL DEFAULT FALSE,
    recommend_sort INTEGER NOT NULL DEFAULT 0,
    stock          INTEGER NOT NULL DEFAULT 0,
    sold_count     INTEGER NOT NULL DEFAULT 0,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_scene_products UNIQUE (tenant_id, scene_id, spu_id)
);
CREATE INDEX IF NOT EXISTS idx_scene_products_scene ON cbos.scene_products (tenant_id, scene_id, is_recommend, recommend_sort);


-- 租户隔离：本域全部表按 tenant_id 强制行级安全
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'scene_products'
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
