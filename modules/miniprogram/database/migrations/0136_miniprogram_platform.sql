-- ============================================================================
-- 0085_miniprogram_platform：小程序周期二身份、预拉取与静态内容源
-- 约定：scene_token 5 分钟有效并绑定 openid；预拉取按 ≤8 模块白名单聚合，价格与库存实时取。
-- 安全：scene_token 表启用 ENABLE + FORCE RLS，全部函数 SECURITY DEFINER 且仅授 service_role；
--       不返回成本、SKU 编码、openid 与完整手机号。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，RLS 策略按存在性条件创建。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.scene_token (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    scene_code  TEXT NOT NULL,
    openid      TEXT NOT NULL,
    customer_id BIGINT NOT NULL,
    token_hash  TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'ISSUED',
    expires_at  TIMESTAMPTZ NOT NULL,
    used_at     TIMESTAMPTZ NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_scene_token_hash UNIQUE (token_hash),
    CONSTRAINT ck_scene_token_status CHECK (status IN ('ISSUED', 'USED', 'EXPIRED'))
);
CREATE INDEX IF NOT EXISTS idx_scene_token_scope ON cbos.scene_token (tenant_id, openid, status, expires_at DESC);

ALTER TABLE cbos.scene_token ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbos.scene_token FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'cbos' AND tablename = 'scene_token' AND policyname = 'tenant_isolation'
    ) THEN
        CREATE POLICY tenant_isolation ON cbos.scene_token
            USING (tenant_id = current_setting('app.current_tenant', true)::bigint)
            WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint);
    END IF;
END;
$$;

-- 扫码解析并签发一次性 scene_token：断言码租户等于服务端租户，按 (tenant_id, openid) upsert customer
CREATE OR REPLACE FUNCTION public.scene_customer_identity(
    p_code text,
    p_openid text,
    p_tenant_id bigint
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_scene cbos.scene_code%ROWTYPE;
    v_customer_id bigint;
    v_token text;
    v_expires_at timestamptz;
BEGIN
    IF p_code IS NULL OR p_code !~ '^[A-Za-z0-9_-]{4,32}$' OR p_openid IS NULL OR length(p_openid) = 0 THEN
        RAISE EXCEPTION 'INVALID_PARAMS';
    END IF;
    SELECT * INTO v_scene FROM cbos.scene_code
    WHERE code = p_code AND status = 1 AND (expires_at IS NULL OR expires_at > NOW());
    IF NOT FOUND OR v_scene.tenant_id <> p_tenant_id THEN
        RETURN NULL;
    END IF;
    INSERT INTO cbos.customer (tenant_id, openid) VALUES (p_tenant_id, p_openid)
    ON CONFLICT (tenant_id, openid) DO UPDATE SET updated_at = NOW()
    RETURNING id INTO v_customer_id;
    v_token := encode(gen_random_bytes(32), 'hex');
    v_expires_at := NOW() + INTERVAL '5 minutes';
    INSERT INTO cbos.scene_token (tenant_id, scene_code, openid, customer_id, token_hash, expires_at)
    VALUES (p_tenant_id, p_code, p_openid, v_customer_id, encode(digest(v_token, 'sha256'), 'hex'), v_expires_at);
    RETURN jsonb_build_object(
        'item', jsonb_build_object(
            'code', v_scene.code,
            'codeType', v_scene.code_type,
            'tenantId', v_scene.tenant_id,
            'storeId', v_scene.store_id,
            'bizId', v_scene.biz_id
        ),
        'customerId', v_customer_id,
        'sceneToken', v_token,
        'expiresAt', v_expires_at
    );
END;
$$;

-- 校验 scene_token 与 openid 绑定关系，不置 used_at，以支持同一次扫码 5 分钟内的聚合与下单链路
CREATE OR REPLACE FUNCTION public.scene_token_verify(
    p_tenant_id bigint,
    p_scene_token text,
    p_openid text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_token cbos.scene_token%ROWTYPE;
BEGIN
    IF p_scene_token IS NULL OR length(p_scene_token) <> 64 OR p_openid IS NULL THEN
        RETURN NULL;
    END IF;
    SELECT * INTO v_token FROM cbos.scene_token
    WHERE tenant_id = p_tenant_id
      AND token_hash = encode(digest(p_scene_token, 'sha256'), 'hex')
      AND openid = p_openid
      AND status = 'ISSUED'
      AND expires_at > NOW();
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    RETURN jsonb_build_object(
        'customerId', v_token.customer_id,
        'sceneCode', v_token.scene_code,
        'openid', v_token.openid,
        'expiresAt', v_token.expires_at
    );
END;
$$;

-- 启动预拉取聚合：≤8 模块白名单，products 复用 public.mall_home 白名单，匿名返回零值/空数组
CREATE OR REPLACE FUNCTION public.mall_prefetch_bundle(
    p_tenant_id bigint,
    p_scene_code text,
    p_customer_id bigint,
    p_modules text[]
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_categories jsonb := '[]'::jsonb;
    v_products jsonb := '{"items":[]}'::jsonb;
    v_scene jsonb := 'null'::jsonb;
    v_user jsonb := 'null'::jsonb;
    v_configs jsonb := '[]'::jsonb;
    v_banners jsonb := '[]'::jsonb;
    v_version text;
BEGIN
    IF p_modules IS NULL OR array_length(p_modules, 1) IS NULL OR array_length(p_modules, 1) > 8 THEN
        RAISE EXCEPTION 'INVALID_MODULES';
    END IF;
    IF 'categories' = ANY(p_modules) THEN
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id', c.id, 'parentId', c.parent_id, 'name', c.name, 'image', c.image, 'sort', c.sort
        ) ORDER BY c.sort, c.id), '[]'::jsonb)
        INTO v_categories FROM cbos.product_categories AS c
        WHERE c.tenant_id = p_tenant_id AND c.status = 1;
    END IF;
    IF 'products' = ANY(p_modules) THEN
        v_products := public.mall_home(p_tenant_id, '{}'::jsonb);
    END IF;
    IF 'scene' = ANY(p_modules) AND p_scene_code IS NOT NULL THEN
        SELECT jsonb_build_object('code', s.code, 'codeType', s.code_type, 'storeId', s.store_id, 'bizId', s.biz_id)
        INTO v_scene FROM cbos.scene_code AS s
        WHERE s.tenant_id = p_tenant_id AND s.code = p_scene_code AND s.status = 1
          AND (s.expires_at IS NULL OR s.expires_at > NOW());
    END IF;
    IF 'userInfo' = ANY(p_modules) AND p_customer_id IS NOT NULL THEN
        SELECT jsonb_build_object('id', c.id, 'nickname', c.nickname, 'avatar', c.avatar)
        INTO v_user FROM cbos.customer AS c
        WHERE c.tenant_id = p_tenant_id AND c.id = p_customer_id AND c.status = 1;
    END IF;
    IF 'configs' = ANY(p_modules) THEN
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id', i.id, 'title', i.title, 'image', i.image, 'targetPath', i.target_path, 'sort', i.sort
        ) ORDER BY i.sort, i.id), '[]'::jsonb)
        INTO v_configs FROM cbos.mini_program_item AS i
        WHERE i.tenant_id = p_tenant_id AND i.status = 1 AND i.item_type = 'MODULE';
    END IF;
    IF 'banners' = ANY(p_modules) THEN
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id', b.id, 'title', b.title, 'image', b.image, 'targetPath', b.target_path, 'sort', b.sort
        ) ORDER BY b.sort, b.id), '[]'::jsonb)
        INTO v_banners FROM (
            SELECT * FROM cbos.mini_program_item
            WHERE tenant_id = p_tenant_id AND status = 1 AND item_type = 'BANNER'
            ORDER BY sort, id LIMIT 5
        ) AS b;
    END IF;
    v_version := md5(
        COALESCE((SELECT MAX(updated_at)::text FROM cbos.products WHERE tenant_id = p_tenant_id), '')
        || COALESCE((SELECT MAX(updated_at)::text FROM cbos.product_categories WHERE tenant_id = p_tenant_id), '')
        || COALESCE((SELECT MAX(updated_at)::text FROM cbos.mini_program_item WHERE tenant_id = p_tenant_id), '')
    );
    RETURN jsonb_build_object(
        'version', v_version,
        'categories', v_categories,
        'products', v_products,
        'scene', v_scene,
        'cartCount', 0,
        'userInfo', v_user,
        'notifications', '[]'::jsonb,
        'configs', v_configs,
        'banners', v_banners
    );
END;
$$;

-- 静态内容与售后模板原文：由服务端编译为受信任节点白名单 AST 后下发
CREATE OR REPLACE FUNCTION public.miniprogram_content_source(
    p_tenant_id bigint,
    p_kind text,
    p_key text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_post cbos.posts%ROWTYPE;
    v_template_id bigint;
BEGIN
    IF p_kind = 'aftersale_template' THEN
        SELECT aftersale_template_id INTO v_template_id FROM cbos.products
        WHERE tenant_id = p_tenant_id AND id = p_key::bigint AND status = 1;
        IF v_template_id IS NULL THEN RETURN NULL; END IF;
        SELECT * INTO v_post FROM cbos.posts
        WHERE tenant_id = p_tenant_id AND id = v_template_id
          AND post_type = 'aftersale_template' AND status = 'published';
    ELSIF p_kind = 'page' THEN
        SELECT * INTO v_post FROM cbos.posts
        WHERE tenant_id = p_tenant_id AND post_type = 'page' AND slug = p_key AND status = 'published';
    ELSE
        RETURN NULL;
    END IF;
    IF NOT FOUND THEN RETURN NULL; END IF;
    RETURN jsonb_build_object(
        'postId', v_post.id,
        'title', v_post.title,
        'content', v_post.content,
        'version', md5(v_post.updated_at::text)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.scene_customer_identity(text, text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.scene_token_verify(bigint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mall_prefetch_bundle(bigint, text, bigint, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.miniprogram_content_source(bigint, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.scene_customer_identity(text, text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.scene_token_verify(bigint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mall_prefetch_bundle(bigint, text, bigint, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.miniprogram_content_source(bigint, text, text) TO service_role;
