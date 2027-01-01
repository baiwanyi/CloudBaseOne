-- ============================================================================
-- 0006_client_comment：客户端评论最终态
-- 归纳来源：0016_client_comment
-- 约束：按文件名升序执行；租户归属表启用 FORCE RLS，RPC 为 SECURITY DEFINER 且仅授 service_role；
--       业务查询一律参数化，禁止 SQL 拼接，tenant_id 由云函数按登录会话推导。
-- ============================================================================

-- ============================================================================
-- 0016_client_comment：消费端评论提交表与幂等写入 RPC
-- 约定：按 (tenant_id, app_key, client_request_id) 唯一实现幂等；提交后状态固定为 PENDING。
-- 安全：启用 ENABLE + FORCE RLS；RPC 以 SECURITY DEFINER + 固定 search_path 执行；
--       撤销 PUBLIC 仅授 service_role；内容长度与状态由 CHECK 约束强制。
-- 幂等：重复提交同一 client_request_id 返回首次创建的记录，不重复写入。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.client_comment (
    id                BIGSERIAL PRIMARY KEY,
    tenant_id         BIGINT NOT NULL,
    public_id         TEXT NOT NULL,
    app_key           TEXT NOT NULL,
    client_request_id TEXT NOT NULL,
    author_name       TEXT NOT NULL DEFAULT '',
    content           TEXT NOT NULL,
    status            TEXT NOT NULL DEFAULT 'PENDING',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_client_comment_idempotency UNIQUE (tenant_id, app_key, client_request_id),
    CONSTRAINT ck_client_comment_public_id CHECK (public_id <> '' AND char_length(public_id) <= 128),
    CONSTRAINT ck_client_comment_author CHECK (char_length(author_name) <= 64),
    CONSTRAINT ck_client_comment_content CHECK (content <> '' AND char_length(content) <= 4000),
    CONSTRAINT ck_client_comment_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED'))
);
CREATE INDEX IF NOT EXISTS idx_client_comment_public ON cbos.client_comment (tenant_id, public_id, status, created_at DESC);

ALTER TABLE cbos.client_comment ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.client_comment FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos.client_comment;
CREATE POLICY tenant_isolation ON cbos.client_comment
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

CREATE OR REPLACE FUNCTION public.client_comment_submit(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_public_id text := LEFT(btrim(COALESCE(v_payload->>'publicId', '')), 128);
    v_app_key text := LEFT(btrim(COALESCE(v_payload->>'appKey', '')), 36);
    v_request_id text := LEFT(btrim(COALESCE(v_payload->>'clientRequestId', '')), 64);
    v_author text := LEFT(btrim(COALESCE(v_payload->>'authorName', '')), 64);
    v_content text := LEFT(btrim(COALESCE(v_payload->>'content', '')), 4000);
    v_existing cbos.client_comment%ROWTYPE;
    v_row cbos.client_comment%ROWTYPE;
BEGIN
    IF v_public_id = '' OR v_app_key !~ '^ak_[a-f0-9]{32}$' OR v_request_id = '' OR v_content = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '评论参数不合法');
    END IF;
    SELECT * INTO v_existing FROM cbos.client_comment AS c
    WHERE c.tenant_id = p_tenant_id AND c.app_key = v_app_key AND c.client_request_id = v_request_id
    LIMIT 1;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_existing.id, 'status', v_existing.status, 'createdAt', v_existing.created_at
        ));
    END IF;
    INSERT INTO cbos.client_comment (tenant_id, public_id, app_key, client_request_id, author_name, content)
    VALUES (p_tenant_id, v_public_id, v_app_key, v_request_id, v_author, v_content)
    RETURNING * INTO v_row;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_row.id, 'status', v_row.status, 'createdAt', v_row.created_at
    ));
END;
$$;

REVOKE ALL ON FUNCTION public.client_comment_submit (bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.client_comment_submit (bigint, jsonb) TO service_role;
