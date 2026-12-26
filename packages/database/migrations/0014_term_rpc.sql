-- ============================================================================
-- 0014_term_rpc：分类管理写入与删除 RPC。
--
-- 说明：分类本体存 cbos.terms，分类法存 cbos.term_taxonomy；术语在无分类法引用时一并清理。
-- 安全：全部 SECURITY DEFINER、固定 search_path、撤销 PUBLIC 执行权、仅授 service_role；入参一律占位符。
-- 幂等：CREATE OR REPLACE 可重复执行；删除经 term_relationships 与 termmeta 外键级联清理关联。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.content_term_upsert(
    p_tenant_id bigint,
    p_term_id bigint,
    p_taxonomy text,
    p_name text,
    p_slug text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_term_id bigint;
    v_taxonomy_id bigint;
BEGIN
    IF p_term_id > 0 THEN
        SELECT tt.term_id INTO v_term_id
        FROM cbos.term_taxonomy AS tt
        WHERE tt.tenant_id = p_tenant_id AND tt.id = p_term_id AND tt.taxonomy = p_taxonomy;
        IF v_term_id IS NULL THEN
            RETURN 'null'::jsonb;
        END IF;
        UPDATE cbos.terms AS t SET
            name = p_name,
            slug = p_slug,
            updated_at = NOW()
        WHERE t.tenant_id = p_tenant_id AND t.id = v_term_id;
        RETURN jsonb_build_object('id', p_term_id);
    ELSE
        INSERT INTO cbos.terms (tenant_id, name, slug)
        VALUES (p_tenant_id, p_name, p_slug)
        RETURNING id INTO v_term_id;
        INSERT INTO cbos.term_taxonomy (tenant_id, term_id, taxonomy)
        VALUES (p_tenant_id, v_term_id, p_taxonomy)
        RETURNING id INTO v_taxonomy_id;
        RETURN jsonb_build_object('id', v_taxonomy_id);
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.content_term_delete(
    p_tenant_id bigint,
    p_term_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_term_id bigint;
BEGIN
    SELECT term_id INTO v_term_id
    FROM cbos.term_taxonomy
    WHERE tenant_id = p_tenant_id AND id = p_term_id;
    IF v_term_id IS NULL THEN
        RETURN 'null'::jsonb;
    END IF;

    DELETE FROM cbos.term_taxonomy
    WHERE tenant_id = p_tenant_id AND id = p_term_id;

    IF NOT EXISTS (
        SELECT 1 FROM cbos.term_taxonomy
        WHERE tenant_id = p_tenant_id AND term_id = v_term_id
    ) THEN
        DELETE FROM cbos.terms
        WHERE tenant_id = p_tenant_id AND id = v_term_id;
    END IF;

    RETURN jsonb_build_object('id', p_term_id);
END $$;

REVOKE ALL ON FUNCTION public.content_term_upsert(bigint, bigint, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_term_delete(bigint, bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.content_term_upsert(bigint, bigint, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_term_delete(bigint, bigint) TO service_role;
