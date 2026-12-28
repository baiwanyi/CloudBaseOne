-- ============================================================================
-- 0137_public_option：公开配置白名单表与 RPC（运行时控制匿名读取边界）
-- 与 schema/0014_public_option.sql 结构同步，另含 21 个初始公开键幂等种子
-- 约定：按 (tenant_id, config_key) 唯一；仅允许非加密且已启用的 system_config 键加入。
-- 安全：启用 ENABLE + FORCE RLS；RPC 以 SECURITY DEFINER + 固定 search_path 执行；
--       撤销 PUBLIC 仅授 service_role，禁止匿名直接写白名单。
-- 幂等：CREATE TABLE / INDEX / POLICY 与 CREATE OR REPLACE FUNCTION 可重复执行。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.public_option (
    tenant_id  BIGINT NOT NULL,
    config_key TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, config_key)
);

ALTER TABLE cbos.public_option ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.public_option FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON cbos.public_option;
CREATE POLICY tenant_isolation ON cbos.public_option
    USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);

CREATE OR REPLACE FUNCTION public.public_option_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(o.config_key ORDER BY o.config_key), '[]'::jsonb)
    FROM cbos.public_option AS o
    WHERE o.tenant_id = p_tenant_id;
$$;

CREATE OR REPLACE FUNCTION public.public_option_grant(p_tenant_id bigint, p_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_key text := LEFT(btrim(COALESCE(p_key, '')), 128);
BEGIN
    IF v_key !~ '^[a-z][a-z0-9_]{0,127}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '配置键不合法');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.system_config AS c
        WHERE c.tenant_id = p_tenant_id AND c.config_key = v_key AND c.status = 1 AND c.is_encrypted = false
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '配置项不存在、已停用或为加密项');
    END IF;
    INSERT INTO cbos.public_option (tenant_id, config_key) VALUES (p_tenant_id, v_key)
    ON CONFLICT (tenant_id, config_key) DO NOTHING;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('key', v_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.public_option_revoke(p_tenant_id bigint, p_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_key text := LEFT(btrim(COALESCE(p_key, '')), 128);
BEGIN
    DELETE FROM cbos.public_option WHERE tenant_id = p_tenant_id AND config_key = v_key;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('key', v_key));
END;
$$;

INSERT INTO cbos.public_option (tenant_id, config_key)
SELECT c.tenant_id, c.config_key
FROM cbos.system_config AS c
WHERE c.tenant_id = 1
  AND c.is_encrypted = false
  AND c.config_key IN (
      'site_appname', 'site_slogan', 'site_author', 'site_description', 'site_keywords', 'default_lang',
      'image_thumbnail_mode', 'image_thumbnail_width', 'image_thumbnail_height', 'image_crop_mode',
      'image_crop_width', 'image_crop_height', 'image_crop_offset_x', 'image_crop_offset_y',
      'image_crop_gravity', 'image_rotate', 'image_format', 'image_quality', 'image_blur_radius',
      'image_blur_sigma', 'image_sharpen'
  )
ON CONFLICT (tenant_id, config_key) DO NOTHING;

REVOKE ALL ON FUNCTION public.public_option_list (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_option_grant (bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_option_revoke (bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_option_list (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.public_option_grant (bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.public_option_revoke (bigint, text) TO service_role;
