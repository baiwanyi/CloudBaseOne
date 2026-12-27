-- ============================================================================
-- 0055_operations_rpc：运营位、档位广告、公告与小程序首页模块 RPC
-- 约定：广告按租户档位与权重在服务端注入，档位来自租户套餐记录不由客户端传入；
--       公告与小程序模块按启用状态与时间窗口过滤后下发。
-- 安全：SECURITY DEFINER + 固定 search_path + REVOKE PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ad_slot_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_code TEXT := NULLIF(btrim(COALESCE(p_payload->>'code', '')), '');
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
BEGIN
    IF v_code IS NULL OR v_code !~ '^[A-Za-z0-9_-]{2,32}$' OR v_name = '' OR char_length(v_name) > 64
       OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '运营位参数不合法');
    END IF;
    INSERT INTO cbos.ad_slot (tenant_id, code, name, status)
    VALUES (p_tenant_id, v_code, v_name, v_status)
    ON CONFLICT (tenant_id, code) DO UPDATE
        SET name = EXCLUDED.name, status = EXCLUDED.status, updated_at = NOW();
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('code', v_code, 'name', v_name));
END;
$$;

CREATE OR REPLACE FUNCTION public.ad_slot_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', s.id, 'code', s.code, 'name', s.name, 'status', s.status
        ) ORDER BY s.id)
        FROM cbos.ad_slot AS s WHERE s.tenant_id = p_tenant_id
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.ad_material_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_slot_id BIGINT := NULLIF(p_payload->>'slotId', '')::bigint;
    v_title TEXT := btrim(COALESCE(p_payload->>'title', ''));
    v_tier TEXT := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'tier', '')), ''), 'ALL');
    v_weight INTEGER := COALESCE(NULLIF(p_payload->>'weight', '')::integer, 0);
    v_start TIMESTAMPTZ := NULLIF(p_payload->>'startAt', '')::timestamptz;
    v_end TIMESTAMPTZ := NULLIF(p_payload->>'endAt', '')::timestamptz;
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
BEGIN
    IF v_title = '' OR char_length(v_title) > 128 OR v_tier NOT IN ('ALL', 'FREE', 'PERSONAL', 'STANDARD', 'PRO', 'ENTERPRISE')
       OR v_weight < 0 OR v_weight > 1000 OR v_start IS NULL OR v_end IS NULL OR v_start >= v_end
       OR v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '广告素材参数不合法');
    END IF;
    IF v_id IS NOT NULL THEN
        UPDATE cbos.ad_material AS m
           SET slot_id = v_slot_id, title = v_title, image = NULLIF(btrim(COALESCE(p_payload->>'image', '')), ''),
               target_url = NULLIF(btrim(COALESCE(p_payload->>'targetUrl', '')), ''),
               tier = v_tier, weight = v_weight, start_at = v_start, end_at = v_end,
               status = v_status, updated_at = NOW()
         WHERE m.id = v_id AND m.tenant_id = p_tenant_id;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '广告素材不存在');
        END IF;
    ELSE
        IF v_slot_id IS NULL OR NOT EXISTS (
            SELECT 1 FROM cbos.ad_slot AS s WHERE s.id = v_slot_id AND s.tenant_id = p_tenant_id
        ) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '运营位不存在');
        END IF;
        INSERT INTO cbos.ad_material
            (tenant_id, slot_id, title, image, target_url, tier, weight, start_at, end_at, status)
        VALUES (p_tenant_id, v_slot_id, v_title,
                NULLIF(btrim(COALESCE(p_payload->>'image', '')), ''),
                NULLIF(btrim(COALESCE(p_payload->>'targetUrl', '')), ''),
                v_tier, v_weight, v_start, v_end, v_status)
        RETURNING id INTO v_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'title', v_title, 'tier', v_tier));
END;
$$;

-- 档位广告服务端注入：tier=ALL 或匹配租户档位，按权重与 ID 排序
CREATE OR REPLACE FUNCTION public.ad_material_list(p_tenant_id bigint, p_slot_code text, p_tier text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', m.id, 'slotCode', s.code, 'title', m.title, 'image', m.image,
            'targetUrl', m.target_url, 'tier', m.tier, 'weight', m.weight
        ) ORDER BY m.weight DESC, m.id ASC)
        FROM cbos.ad_material AS m
        JOIN cbos.ad_slot AS s ON s.id = m.slot_id AND s.tenant_id = m.tenant_id
        WHERE m.tenant_id = p_tenant_id AND s.status = 1 AND m.status = 1
          AND (NULLIF(btrim(p_slot_code), '') IS NULL OR s.code = btrim(p_slot_code))
          AND m.start_at <= NOW() AND m.end_at > NOW()
          AND (m.tier = 'ALL' OR m.tier = COALESCE(NULLIF(btrim(p_tier), ''), 'FREE'))
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.announcement_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_title TEXT := btrim(COALESCE(p_payload->>'title', ''));
    v_content TEXT := btrim(COALESCE(p_payload->>'content', ''));
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
    v_start TIMESTAMPTZ := NULLIF(p_payload->>'startAt', '')::timestamptz;
    v_end TIMESTAMPTZ := NULLIF(p_payload->>'endAt', '')::timestamptz;
BEGIN
    IF v_title = '' OR char_length(v_title) > 128 OR v_content = '' OR char_length(v_content) > 4000
       OR v_status NOT IN (0, 1) OR v_start IS NULL OR v_end IS NULL OR v_start >= v_end THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '公告参数不合法');
    END IF;
    IF v_id IS NOT NULL THEN
        UPDATE cbos.announcement AS a
           SET title = v_title, content = v_content, status = v_status, start_at = v_start,
               end_at = v_end, updated_at = NOW()
         WHERE a.id = v_id AND a.tenant_id = p_tenant_id;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '公告不存在');
        END IF;
    ELSE
        INSERT INTO cbos.announcement (tenant_id, title, content, status, start_at, end_at)
        VALUES (p_tenant_id, v_title, v_content, v_status, v_start, v_end)
        RETURNING id INTO v_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'title', v_title));
END;
$$;

CREATE OR REPLACE FUNCTION public.announcement_public_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', a.id, 'title', a.title, 'content', a.content,
            'startAt', to_char(a.start_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'endAt', to_char(a.end_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY a.id DESC)
        FROM cbos.announcement AS a
        WHERE a.tenant_id = p_tenant_id AND a.status = 1 AND a.start_at <= NOW() AND a.end_at > NOW()
    ), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.mini_program_item_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_type TEXT := NULLIF(btrim(COALESCE(p_payload->>'itemType', '')), '');
    v_title TEXT := btrim(COALESCE(p_payload->>'title', ''));
    v_sort INTEGER := COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0);
    v_status SMALLINT := COALESCE(NULLIF(p_payload->>'status', '')::smallint, 1);
BEGIN
    IF v_type NOT IN ('BANNER', 'NAV', 'MODULE', 'NOTICE') OR v_title = '' OR char_length(v_title) > 64
       OR v_status NOT IN (0, 1) OR v_sort < -1000 OR v_sort > 1000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '小程序模块参数不合法');
    END IF;
    IF v_id IS NOT NULL THEN
        UPDATE cbos.mini_program_item AS i
           SET item_type = v_type, title = v_title,
               image = NULLIF(btrim(COALESCE(p_payload->>'image', '')), ''),
               target_path = NULLIF(btrim(COALESCE(p_payload->>'targetPath', '')), ''),
               status = v_status, sort = v_sort, updated_at = NOW()
         WHERE i.id = v_id AND i.tenant_id = p_tenant_id;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '小程序模块不存在');
        END IF;
    ELSE
        INSERT INTO cbos.mini_program_item (tenant_id, item_type, title, image, target_path, status, sort)
        VALUES (p_tenant_id, v_type, v_title,
                NULLIF(btrim(COALESCE(p_payload->>'image', '')), ''),
                NULLIF(btrim(COALESCE(p_payload->>'targetPath', '')), ''),
                v_status, v_sort)
        RETURNING id INTO v_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'title', v_title));
END;
$$;

CREATE OR REPLACE FUNCTION public.mini_program_item_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', i.id, 'itemType', i.item_type, 'title', i.title, 'image', i.image,
            'targetPath', i.target_path, 'sort', i.sort
        ) ORDER BY i.sort ASC, i.id ASC)
        FROM cbos.mini_program_item AS i
        WHERE i.tenant_id = p_tenant_id AND i.status = 1
    ), '[]'::jsonb))
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'ad_slot_upsert(bigint, jsonb)',
        'ad_slot_list(bigint)',
        'ad_material_upsert(bigint, jsonb)',
        'ad_material_list(bigint, text, text)',
        'announcement_upsert(bigint, jsonb)',
        'announcement_public_list(bigint)',
        'mini_program_item_upsert(bigint, jsonb)',
        'mini_program_item_list(bigint)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
