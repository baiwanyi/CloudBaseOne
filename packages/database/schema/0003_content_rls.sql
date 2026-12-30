-- ============================================================================
-- 0003_content_rls：内容域行级隔离策略
--
-- 租户上下文：由链接角色通过 current_setting('app.current_tenant', true)::bigint 注入；未注入时无可见行。
-- 策略口径：全部核心表按 tenant_id 隔离；公开读经 SECURITY DEFINER RPC 强制过滤状态与可见性。
-- 服务角色：RPC 以 SECURITY DEFINER 运行并撤销 PUBLIC 执行权，绕过 RLS 仅在受控函数内发生。
-- 幂等：策略以 DROP POLICY IF EXISTS 后重建，可重复执行。
-- ============================================================================

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'posts', 'postmeta', 'terms', 'term_taxonomy', 'term_relationships',
        'termmeta', 'options', 'sensitive_word'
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

ALTER TABLE cbos_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos_audit_log FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos_audit_log;
CREATE POLICY tenant_isolation ON cbos_audit_log
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

ALTER TABLE cbos_webhook_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos_webhook_outbox FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos_webhook_outbox;
CREATE POLICY tenant_isolation ON cbos_webhook_outbox
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);
