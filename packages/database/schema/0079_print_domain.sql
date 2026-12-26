-- ============================================================================
-- 0079_print_domain：打印设备、模板、任务与补打审计
-- 约定：打印任务按 (tenant_id, order_id, print_type) 幂等，content_snapshot 为下单时内容快照；
--       模板按 (tenant_id, code, version) 版本化，补打写独立 print_record 审计。
-- 安全：四表启用 ENABLE + FORCE RLS 与 tenant_isolation；设备凭据不进入任务快照。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.printer_config (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    store_id   BIGINT NOT NULL,
    name       TEXT NOT NULL,
    protocol   TEXT NOT NULL DEFAULT 'TCP_9100',
    device_key TEXT NOT NULL DEFAULT '',
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_printer_config UNIQUE (tenant_id, store_id, name),
    CONSTRAINT ck_printer_config CHECK (
        name <> '' AND protocol IN ('TCP_9100', 'BLE') AND status IN (0, 1)
    )
);

CREATE TABLE IF NOT EXISTS cbos.print_template (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    code       TEXT NOT NULL,
    name       TEXT NOT NULL,
    print_type TEXT NOT NULL,
    version    INTEGER NOT NULL DEFAULT 1,
    content    TEXT NOT NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_print_template UNIQUE (tenant_id, code, version),
    CONSTRAINT ck_print_template CHECK (
        code ~ '^[A-Za-z0-9_-]{2,32}$' AND name <> '' AND content <> ''
        AND print_type IN ('RECEIPT', 'CUP_LABEL', 'MALL_ORDER') AND version > 0 AND status IN (0, 1)
    )
);

CREATE TABLE IF NOT EXISTS cbos.print_task (
    id               BIGSERIAL PRIMARY KEY,
    tenant_id        BIGINT NOT NULL,
    order_id         BIGINT NOT NULL,
    print_type       TEXT NOT NULL,
    printer_id       BIGINT NULL REFERENCES cbos.printer_config (id) ON DELETE SET NULL,
    template_id      BIGINT NULL REFERENCES cbos.print_template (id) ON DELETE SET NULL,
    content_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    status           SMALLINT NOT NULL DEFAULT 0,
    retry_count      INTEGER NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_print_task UNIQUE (tenant_id, order_id, print_type),
    CONSTRAINT ck_print_task CHECK (
        print_type IN ('RECEIPT', 'CUP_LABEL', 'MALL_ORDER') AND status IN (0, 1, 2) AND retry_count >= 0
    )
);
CREATE INDEX IF NOT EXISTS idx_print_task_pending ON cbos.print_task (tenant_id, status, created_at ASC);

CREATE TABLE IF NOT EXISTS cbos.print_task_record (
    id            BIGSERIAL PRIMARY KEY,
    tenant_id     BIGINT NOT NULL,
    task_id       BIGINT NOT NULL REFERENCES cbos.print_task (id) ON DELETE CASCADE,
    printer_id    BIGINT NULL,
    status        SMALLINT NOT NULL,
    device_result TEXT NULL,
    operator      TEXT NULL,
    is_reprint    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_print_record CHECK (status IN (0, 1, 2))
);
CREATE INDEX IF NOT EXISTS idx_print_task_record ON cbos.print_task_record (tenant_id, task_id, created_at DESC);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['printer_config', 'print_template', 'print_task', 'print_task_record'] LOOP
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
