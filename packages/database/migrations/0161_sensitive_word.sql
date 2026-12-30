-- ============================================================================
-- 0161_sensitive_word：评论敏感词库表与检测 RPC（消费端评论过滤所需最小集）。
-- 约定：敏感词分级 BLOCK（直接拒绝）/REVIEW（转人工）；检测按文本包含匹配，不拼接正则。
-- 安全：表启用 ENABLE + FORCE RLS 与 tenant_isolation；函数 SECURITY DEFINER + 固定 search_path，
--       撤销 PUBLIC 仅授 service_role。
-- 幂等：CREATE TABLE / INDEX / POLICY 与 CREATE OR REPLACE FUNCTION 可重复执行。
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

ALTER TABLE cbos.sensitive_word ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.sensitive_word FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos.sensitive_word;
CREATE POLICY tenant_isolation ON cbos.sensitive_word
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

CREATE OR REPLACE FUNCTION public.sensitive_word_check(p_tenant_id bigint, p_text text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_text TEXT := COALESCE(p_text, '');
    v_hits JSONB;
    v_level TEXT := 'PASS';
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('word', w.word, 'level', w.level) ORDER BY w.id), '[]'::jsonb)
      INTO v_hits
      FROM (
          SELECT word, level, id FROM cbos.sensitive_word
          WHERE tenant_id = p_tenant_id AND status = 1 AND char_length(v_text) > 0
            AND strpos(v_text, word) > 0
          ORDER BY id LIMIT 20
      ) AS w;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_hits) AS h WHERE h->>'level' = 'BLOCK') THEN
        v_level := 'BLOCK';
    ELSIF jsonb_array_length(v_hits) > 0 THEN
        v_level := 'REVIEW';
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('level', v_level, 'hits', v_hits));
END;
$$;

REVOKE ALL ON FUNCTION public.sensitive_word_check(bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sensitive_word_check(bigint, text) TO service_role;
