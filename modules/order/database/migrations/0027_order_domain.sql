-- ============================================================================
-- 0027_order_domain（增量迁移）：订单履约域表（订单 / 明细 / 代理商销售记录）
--
-- 建模约定：订单号在租户内唯一，库存扣减/回滚以订单号作幂等键；代理商销售记录随订单生成供代理商模块读取。
-- 幂等与安全：全部 IF NOT EXISTS；RLS 策略以 DROP POLICY IF EXISTS 后重建。
-- ============================================================================

-- 订单主表：状态机 1=待付款 2=待发货 3=已发货 4=已完成 5=退款中 6=已退款 7=已取消
CREATE TABLE IF NOT EXISTS cbos.orders (
    id             BIGSERIAL PRIMARY KEY,
    tenant_id      TEXT NOT NULL,
    order_no       TEXT NOT NULL,
    scene_id       BIGINT NULL,
    agent_id       BIGINT NULL,
    sharer_id      BIGINT NULL,
    total_amount   NUMERIC(10, 2) NOT NULL DEFAULT 0,
    paid_amount    NUMERIC(10, 2) NOT NULL DEFAULT 0,
    status         SMALLINT NOT NULL DEFAULT 1,
    receiver_name  TEXT NOT NULL DEFAULT '',
    receiver_phone TEXT NOT NULL DEFAULT '',
    receiver_addr  TEXT NOT NULL DEFAULT '',
    remark         TEXT NULL,
    paid_at        TIMESTAMPTZ NULL,
    shipped_at     TIMESTAMPTZ NULL,
    finished_at    TIMESTAMPTZ NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_orders_no UNIQUE (tenant_id, order_no),
    CONSTRAINT ck_orders_status CHECK (status BETWEEN 1 AND 7)
);
CREATE INDEX IF NOT EXISTS idx_orders_list ON cbos.orders (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_agent ON cbos.orders (tenant_id, agent_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_scene ON cbos.orders (tenant_id, scene_id, created_at DESC);

-- 订单明细：冗余商品与规格快照，避免商品改名后订单展示漂移
CREATE TABLE IF NOT EXISTS cbos.order_items (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  TEXT NOT NULL,
    order_id   BIGINT NOT NULL REFERENCES cbos.orders (id) ON DELETE CASCADE,
    spu_id     BIGINT NOT NULL,
    sku_id     BIGINT NOT NULL,
    spu_title  TEXT NOT NULL,
    sku_name   TEXT NOT NULL DEFAULT '',
    price      NUMERIC(10, 2) NOT NULL,
    quantity   INTEGER NOT NULL,
    total      NUMERIC(10, 2) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON cbos.order_items (tenant_id, order_id);

-- 代理商销售与佣金记录：随订单创建，按结算状态管理
CREATE TABLE IF NOT EXISTS cbos.agent_sales_records (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       TEXT NOT NULL,
    agent_id        BIGINT NOT NULL,
    order_id        BIGINT NOT NULL REFERENCES cbos.orders (id) ON DELETE CASCADE,
    order_no        TEXT NOT NULL,
    amount          NUMERIC(10, 2) NOT NULL DEFAULT 0,
    commission_rate NUMERIC(5, 4) NOT NULL DEFAULT 0,
    commission      NUMERIC(10, 2) NOT NULL DEFAULT 0,
    status          SMALLINT NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    settled_at      TIMESTAMPTZ NULL,
    CONSTRAINT uq_agent_sales_records_order UNIQUE (tenant_id, order_id, agent_id)
);
CREATE INDEX IF NOT EXISTS idx_agent_sales_records_agent ON cbos.agent_sales_records (tenant_id, agent_id, status);

-- 租户隔离：本域全部表按 tenant_id 强制行级安全
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'orders', 'order_items', 'agent_sales_records'
    ] LOOP
        EXECUTE format('ALTER TABLE cbos.%I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON cbos.%I', tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON cbos.%I USING (tenant_id = current_setting(''app.tenant_id'', true)) '
            || 'WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))',
            tbl
        );
    END LOOP;
END $$;
