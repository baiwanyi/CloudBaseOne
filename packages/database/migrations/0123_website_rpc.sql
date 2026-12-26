-- ============================================================================
-- 0072_website_rpc：官网内容、套餐、帮助文章、联系表单与档位广告 RPC
-- 约定：联系提交执行敏感词 BLOCK 检测与 IP/手机号分级限流，手机号仅保存尾号脱敏摘要；
--       官网五页与租户单页内容由服务端按 page_key 返回，广告按档位注入。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.site_content_get(p_page_key text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'sectionKey', c.section_key, 'title', c.title, 'body', c.body
        ) ORDER BY c.section_key)
        FROM cbos.site_content AS c
        WHERE c.tenant_id = 1 AND c.page_key = p_page_key AND c.status = 1
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.pricing_plan_list()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'code', p.code, 'name', p.name, 'priceCentsMonthly', p.price_cents_monthly,
            'mallSkuLimit', p.mall_sku_limit, 'mallOrderLimit', p.mall_order_limit,
            'features', p.features
        ) ORDER BY p.price_cents_monthly ASC, p.id ASC)
        FROM cbos.pricing_plan AS p WHERE p.tenant_id = 1 AND p.status = 1
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.help_article_list(p_category text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'slug', a.slug, 'title', a.title, 'category', a.category,
            'publishedAt', to_char(a.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY a.published_at DESC, a.id DESC)
        FROM cbos.help_article AS a
        WHERE a.tenant_id = 1 AND a.status = 1
          AND (NULLIF(btrim(p_category), '') IS NULL OR a.category = btrim(p_category))
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.help_article_get(p_slug text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('item', (
        SELECT jsonb_build_object(
            'slug', a.slug, 'title', a.title, 'content', a.content, 'category', a.category,
            'publishedAt', to_char(a.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        )
        FROM cbos.help_article AS a
        WHERE a.tenant_id = 1 AND a.slug = btrim(p_slug) AND a.status = 1 LIMIT 1
    ))
$$;

-- 联系表单提交：敏感词拦截 + IP/手机号分级限流 + 手机号尾号脱敏
CREATE OR REPLACE FUNCTION public.contact_submit(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_phone TEXT := NULLIF(btrim(COALESCE(p_payload->>'phone', '')), '');
    v_email TEXT := NULLIF(btrim(COALESCE(p_payload->>'email', '')), '');
    v_content TEXT := btrim(COALESCE(p_payload->>'content', ''));
    v_ip_hash TEXT := NULLIF(btrim(COALESCE(p_payload->>'ipHash', '')), '');
    v_check jsonb;
    v_ip_count INTEGER := 0;
    v_phone_count INTEGER := 0;
    v_phone_mask TEXT;
    v_id BIGINT;
BEGIN
    IF v_name = '' OR char_length(v_name) > 64 OR v_content = '' OR char_length(v_content) > 2000
       OR v_ip_hash IS NULL OR v_ip_hash !~ '^[A-Za-z0-9_-]{8,64}$'
       OR (v_phone IS NOT NULL AND v_phone !~ '^[0-9+\- ]{5,32}$')
       OR (v_email IS NOT NULL AND char_length(v_email) > 128) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '联系表单参数不合法');
    END IF;
    v_check := public.sensitive_word_check(1, v_name || ' ' || v_content);
    IF v_check->'data'->>'level' = 'BLOCK' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONTENT_BLOCKED', 'message', '内容包含不允许词汇');
    END IF;
    SELECT COUNT(*)::integer INTO v_ip_count FROM cbos.contact_message AS m
    WHERE m.tenant_id = 1 AND m.ip_hash = v_ip_hash AND m.created_at >= NOW() - INTERVAL '1 minute';
    IF v_ip_count >= 5 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMITED', 'message', '提交过于频繁，请稍后重试');
    END IF;
    IF v_phone IS NOT NULL THEN
        v_phone_mask := '****' || right(v_phone, 4);
        SELECT COUNT(*)::integer INTO v_phone_count FROM cbos.contact_message AS m
        WHERE m.tenant_id = 1 AND m.phone = v_phone_mask AND m.created_at >= NOW() - INTERVAL '1 hour';
        IF v_phone_count >= 3 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMITED', 'message', '该手机号提交过于频繁');
        END IF;
    END IF;
    INSERT INTO cbos.contact_message (tenant_id, name, phone, email, content, ip_hash)
    VALUES (1, v_name, v_phone_mask, v_email, v_content, v_ip_hash)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'status', 0));
END;
$$;

CREATE OR REPLACE FUNCTION public.ad_slots_list(p_tier text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'code', s.code, 'tier', s.tier, 'title', s.title, 'image', s.image, 'targetUrl', s.target_url
        ) ORDER BY s.id)
        FROM cbos.ad_slots AS s
        WHERE s.tenant_id = 1 AND s.status = 1
          AND (s.tier = 'ALL' OR s.tier = COALESCE(NULLIF(btrim(p_tier), ''), 'FREE'))
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.contact_message_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', m.id, 'name', m.name, 'phone', m.phone, 'email', m.email,
            'content', m.content, 'status', m.status,
            'createdAt', to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY m.id DESC)
        FROM cbos.contact_message AS m WHERE m.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'site_content_get(text)',
        'pricing_plan_list()',
        'help_article_list(text)',
        'help_article_get(text)',
        'contact_submit(jsonb)',
        'ad_slots_list(text)',
        'contact_message_list(bigint)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
