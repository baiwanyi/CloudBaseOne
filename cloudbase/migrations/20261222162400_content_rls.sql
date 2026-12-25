-- 0005：内容域行级隔离（新环境首次创建，CREATE POLICY 无 DROP）
DO $$
DECLARE tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['posts','postmeta','terms','term_taxonomy','term_relationships','termmeta','usermeta','options','uploads','uploadmeta'] LOOP
        EXECUTE format('ALTER TABLE cms.%I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE cms.%I FORCE ROW LEVEL SECURITY', tbl);
        EXECUTE format('CREATE POLICY tenant_isolation ON cms.%I USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))', tbl);
    END LOOP;
END $$;
ALTER TABLE cms_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms_audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON cms_audit_log USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
ALTER TABLE cms_webhook_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms_webhook_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON cms_webhook_outbox USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));