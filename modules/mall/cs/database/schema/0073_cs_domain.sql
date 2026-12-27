-- ============================================================================
-- 0073_cs_domain：智能客服域（题库 / 会话 / 上下文 / 消息 / AI 调用 / 微信客服账号）
-- 约定：三级路由 FAQ → AI → 人工，会话按租户绑定与当日配额限制；
--       消息与上下文按 session_id 归属，AI 调用留存 token 与失败原因供审计。
-- 安全：六表启用 ENABLE + FORCE RLS 与 tenant_isolation；微信客服账号 open_kfid 不对外暴露凭据。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.cs_faq (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    question   TEXT NOT NULL,
    answer     TEXT NOT NULL,
    keywords   JSONB NOT NULL DEFAULT '[]'::jsonb,
    status     SMALLINT NOT NULL DEFAULT 1,
    hit_count  BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_cs_faq CHECK (
        question <> '' AND char_length(question) <= 256 AND answer <> '' AND char_length(answer) <= 4000
        AND jsonb_typeof(keywords) = 'array' AND status IN (0, 1) AND hit_count >= 0
    )
);
CREATE INDEX IF NOT EXISTS idx_cs_faq_active ON cbos.cs_faq (tenant_id, status, hit_count DESC);

CREATE TABLE IF NOT EXISTS cbos.cs_session (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    customer_id BIGINT NULL,
    channel     TEXT NOT NULL DEFAULT 'MINI_PROGRAM',
    status      SMALLINT NOT NULL DEFAULT 0,
    route_level TEXT NOT NULL DEFAULT 'FAQ',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_cs_session CHECK (
        channel IN ('MINI_PROGRAM', 'WEB', 'WECHAT_CS') AND status IN (0, 1, 2)
        AND route_level IN ('FAQ', 'AI', 'HUMAN')
    )
);
CREATE INDEX IF NOT EXISTS idx_cs_session_tenant ON cbos.cs_session (tenant_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.cs_session_context (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    session_id   BIGINT NOT NULL UNIQUE REFERENCES cbos.cs_session (id) ON DELETE CASCADE,
    context_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cbos.cs_message (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    session_id  BIGINT NOT NULL REFERENCES cbos.cs_session (id) ON DELETE CASCADE,
    sender      TEXT NOT NULL,
    content     TEXT NOT NULL,
    route_level TEXT NOT NULL DEFAULT 'FAQ',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_cs_message CHECK (
        sender IN ('CUSTOMER', 'BOT', 'AGENT')
        AND content <> '' AND char_length(content) <= 4000
        AND route_level IN ('FAQ', 'AI', 'HUMAN')
    )
);
CREATE INDEX IF NOT EXISTS idx_cs_message_session ON cbos.cs_message (tenant_id, session_id, created_at ASC);

CREATE TABLE IF NOT EXISTS cbos.ai_call_record (
    id               BIGSERIAL PRIMARY KEY,
    tenant_id        BIGINT NOT NULL,
    session_id       BIGINT NULL,
    prompt_tokens    INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    status           TEXT NOT NULL DEFAULT 'SUCCESS',
    reason           TEXT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_ai_call_record CHECK (
        prompt_tokens >= 0 AND completion_tokens >= 0 AND status IN ('SUCCESS', 'FAILED', 'SKIPPED')
    )
);

CREATE TABLE IF NOT EXISTS cbos.wx_cs_account (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    open_kfid  TEXT NOT NULL,
    name       TEXT NOT NULL,
    status     SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_wx_cs_account UNIQUE (tenant_id, open_kfid),
    CONSTRAINT ck_wx_cs_account CHECK (open_kfid <> '' AND name <> '' AND status IN (0, 1))
);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'cs_faq', 'cs_session', 'cs_session_context', 'cs_message', 'ai_call_record', 'wx_cs_account'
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
