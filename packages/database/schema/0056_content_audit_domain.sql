-- ============================================================================
-- 0056_content_audit_domain：敏感词库与内容审核表
-- 约定：敏感词分级 BLOCK（直接拒绝）与 REVIEW（转人工审核）；内容审核按 (tenant_id, ref_type, ref_id) 幂等；
--       审核前后状态写 audit_diff_json，审核人与提交人不得同账号。
-- 安全：两表启用 ENABLE + FORCE RLS 与 tenant_isolation；敏感词原文仅管理面可见。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.sensitive_word (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    word       TEXT NOT NULL,
    level      TEXT NOT NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_sensitive_word UNIQUE (tenant_id, word),
    CONSTRAINT ck_sensitive_word CHECK (
        char_length(btrim(word)) BETWEEN 1 AND 64 AND level IN ('BLOCK', 'REVIEW') AND status IN (0, 1)
    )
);
CREATE INDEX IF NOT EXISTS idx_sensitive_word_active ON cbos.sensitive_word (tenant_id, status, level);

CREATE TABLE IF NOT EXISTS cbos.content_audit (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL,
    ref_type        TEXT NOT NULL,
    ref_id          BIGINT NOT NULL,
    status          SMALLINT NOT NULL DEFAULT 0,
    submit_by       TEXT NULL,
    audit_by        TEXT NULL,
    reason          TEXT NULL,
    audit_diff_json JSONB NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    audited_at      TIMESTAMPTZ NULL,
    CONSTRAINT uq_content_audit_ref UNIQUE (tenant_id, ref_type, ref_id),
    CONSTRAINT ck_content_audit_type CHECK (ref_type IN ('POST', 'REVIEW', 'COMMENT')),
    CONSTRAINT ck_content_audit_status CHECK (status IN (0, 1, 2)),
    CONSTRAINT ck_content_audit_separation CHECK (audit_by IS NULL OR audit_by IS DISTINCT FROM submit_by)
);
CREATE INDEX IF NOT EXISTS idx_content_audit_queue ON cbos.content_audit (tenant_id, status, created_at DESC);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['sensitive_word', 'content_audit'] LOOP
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
