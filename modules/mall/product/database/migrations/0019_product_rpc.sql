-- ============================================================================
-- 0019_product_rpc（增量迁移）：商品域 RPC（分类 / 品牌 / 属性 / 商品 / SKU / 库存）
--
-- 说明：共享 PG 无 TCP 连接串，云函数经 RDB + API Key 调用 public 下 SECURITY DEFINER 函数。
-- 返回约定：读函数直接返回 jsonb 数据；写函数返回 {ok:true,data} 或 {ok:false,code,message}。
-- 安全：全部函数固定 search_path、撤销 PUBLIC 执行权、仅授予 service_role；入参一律占位符。
-- 幂等：CREATE OR REPLACE 可重复执行；库存扣减/回滚在函数事务内加行锁并依赖唯一键保证幂等。
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 分类
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.product_category_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', c.id,
        'parentId', c.parent_id,
        'name', c.name,
        'image', c.image,
        'sort', c.sort,
        'status', c.status,
        'createdAt', to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(c.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY c.sort, c.id), '[]'::jsonb)
    FROM cbos.product_categories AS c
    WHERE c.tenant_id = p_tenant_id
$$;

CREATE OR REPLACE FUNCTION public.product_category_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_parent_id BIGINT := NULLIF(p_payload->>'parentId', '')::bigint;
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_image TEXT := NULLIF(btrim(COALESCE(p_payload->>'image', '')), '');
    v_sort INTEGER := COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0);
    v_status INTEGER := COALESCE(NULLIF(p_payload->>'status', '')::integer, 1);
    v_has_cycle BOOLEAN := FALSE;
    v_new_id BIGINT;
BEGIN
    IF v_name = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '分类名称不能为空');
    END IF;
    IF v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '分类状态不合法');
    END IF;
    IF v_id > 0 THEN
        PERFORM 1 FROM cbos.product_categories AS c
        WHERE c.id = v_id AND c.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '分类不存在');
        END IF;
    END IF;
    IF v_parent_id IS NOT NULL THEN
        IF v_parent_id = v_id THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '父分类不能是自己');
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM cbos.product_categories AS c
            WHERE c.id = v_parent_id AND c.tenant_id = p_tenant_id
        ) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '父分类不存在');
        END IF;
        IF v_id > 0 THEN
            WITH RECURSIVE descendants AS (
                SELECT c.id FROM cbos.product_categories AS c
                WHERE c.tenant_id = p_tenant_id AND c.parent_id = v_id
                UNION ALL
                SELECT c.id FROM cbos.product_categories AS c
                JOIN descendants AS d ON c.parent_id = d.id
                WHERE c.tenant_id = p_tenant_id
            )
            SELECT EXISTS (SELECT 1 FROM descendants WHERE id = v_parent_id) INTO v_has_cycle;
            IF v_has_cycle THEN
                RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '不能将子孙分类设为父分类');
            END IF;
        END IF;
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.product_categories AS c
        SET parent_id = v_parent_id, name = v_name, image = v_image, sort = v_sort,
            status = v_status, updated_at = NOW()
        WHERE c.id = v_id AND c.tenant_id = p_tenant_id;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.product_categories (tenant_id, parent_id, name, image, sort, status)
        VALUES (p_tenant_id, v_parent_id, v_name, v_image, v_sort, v_status)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_category_delete(p_tenant_id bigint, p_category_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    PERFORM 1 FROM cbos.product_categories AS c
    WHERE c.id = p_category_id AND c.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '分类不存在');
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.product_categories AS c
        WHERE c.tenant_id = p_tenant_id AND c.parent_id = p_category_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '该分类下存在子分类，请先删除子分类');
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.products AS p
        WHERE p.tenant_id = p_tenant_id AND p.category_id = p_category_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '该分类下存在关联商品，无法删除');
    END IF;
    DELETE FROM cbos.product_categories AS c WHERE c.id = p_category_id AND c.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_category_id));
END;
$$;

-- ----------------------------------------------------------------------------
-- 品牌
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.product_brand_list(
    p_tenant_id bigint,
    p_keyword text,
    p_page integer,
    p_page_size integer
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH filtered AS (
        SELECT b.* FROM cbos.product_brands AS b
        WHERE b.tenant_id = p_tenant_id
          AND (COALESCE(p_keyword, '') = '' OR position(lower(p_keyword) IN lower(b.name)) > 0)
    ),
    safe AS (
        SELECT * FROM filtered
        ORDER BY sort, id
        LIMIT LEAST(GREATEST(COALESCE(p_page_size, 20), 1), 100)
        OFFSET GREATEST(COALESCE(p_page, 1) - 1, 0) * LEAST(GREATEST(COALESCE(p_page_size, 20), 1), 100)
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', b.id,
                'name', b.name,
                'image', b.image,
                'description', b.description,
                'sort', b.sort,
                'status', b.status,
                'createdAt', to_char(b.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'updatedAt', to_char(b.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY b.sort, b.id)
            FROM safe AS b
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered)
    )
$$;

CREATE OR REPLACE FUNCTION public.product_brand_active(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', b.id, 'name', b.name, 'image', b.image
    ) ORDER BY b.sort, b.id), '[]'::jsonb)
    FROM cbos.product_brands AS b
    WHERE b.tenant_id = p_tenant_id AND b.status = 1
$$;

CREATE OR REPLACE FUNCTION public.product_brand_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_image TEXT := NULLIF(btrim(COALESCE(p_payload->>'image', '')), '');
    v_description TEXT := NULLIF(btrim(COALESCE(p_payload->>'description', '')), '');
    v_sort INTEGER := COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0);
    v_status INTEGER := COALESCE(NULLIF(p_payload->>'status', '')::integer, 1);
    v_new_id BIGINT;
BEGIN
    IF v_name = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '品牌名称不能为空');
    END IF;
    IF v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '品牌状态不合法');
    END IF;
    IF v_id > 0 THEN
        PERFORM 1 FROM cbos.product_brands AS b
        WHERE b.id = v_id AND b.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '品牌不存在');
        END IF;
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.product_brands AS b
        WHERE b.tenant_id = p_tenant_id AND b.name = v_name AND b.id <> v_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '品牌名称已存在');
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.product_brands AS b
        SET name = v_name, image = v_image, description = v_description,
            sort = v_sort, status = v_status, updated_at = NOW()
        WHERE b.id = v_id AND b.tenant_id = p_tenant_id;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.product_brands (tenant_id, name, image, description, sort, status)
        VALUES (p_tenant_id, v_name, v_image, v_description, v_sort, v_status)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_brand_delete(p_tenant_id bigint, p_brand_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_count INTEGER := 0;
BEGIN
    PERFORM 1 FROM cbos.product_brands AS b
    WHERE b.id = p_brand_id AND b.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '品牌不存在');
    END IF;
    SELECT COUNT(*)::integer INTO v_count FROM cbos.products AS p
    WHERE p.tenant_id = p_tenant_id AND p.brand_id = p_brand_id;
    IF v_count > 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION',
            'message', '该品牌已被 ' || v_count || ' 个商品引用，无法删除');
    END IF;
    DELETE FROM cbos.product_brands AS b WHERE b.id = p_brand_id AND b.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_brand_id));
END;
$$;

-- ----------------------------------------------------------------------------
-- 属性分组 / 属性定义 / 预设值 / 分类绑定 / SPU 属性值
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.product_attribute_group_list(p_tenant_id bigint, p_keyword text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', g.id,
        'name', g.name,
        'sort', g.sort,
        'status', g.status,
        'remark', g.remark,
        'attributeCount', (
            SELECT COUNT(*)::integer FROM cbos.product_attributes AS a
            WHERE a.tenant_id = g.tenant_id AND a.group_id = g.id
        ),
        'createdAt', to_char(g.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(g.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY g.sort, g.id), '[]'::jsonb)
    FROM cbos.product_attribute_groups AS g
    WHERE g.tenant_id = p_tenant_id
      AND (COALESCE(p_keyword, '') = '' OR position(lower(p_keyword) IN lower(g.name)) > 0)
$$;

CREATE OR REPLACE FUNCTION public.product_attribute_group_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_sort INTEGER := COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0);
    v_status INTEGER := COALESCE(NULLIF(p_payload->>'status', '')::integer, 1);
    v_remark TEXT := NULLIF(btrim(COALESCE(p_payload->>'remark', '')), '');
    v_new_id BIGINT;
BEGIN
    IF v_name = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '属性分组名称不能为空');
    END IF;
    IF v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '属性分组状态不合法');
    END IF;
    IF v_id > 0 THEN
        PERFORM 1 FROM cbos.product_attribute_groups AS g
        WHERE g.id = v_id AND g.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '属性分组不存在');
        END IF;
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.product_attribute_groups AS g
        WHERE g.tenant_id = p_tenant_id AND g.name = v_name AND g.id <> v_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '属性分组名称已存在');
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.product_attribute_groups AS g
        SET name = v_name, sort = v_sort, status = v_status, remark = v_remark, updated_at = NOW()
        WHERE g.id = v_id AND g.tenant_id = p_tenant_id;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.product_attribute_groups (tenant_id, name, sort, status, remark)
        VALUES (p_tenant_id, v_name, v_sort, v_status, v_remark)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_attribute_group_delete(p_tenant_id bigint, p_group_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    PERFORM 1 FROM cbos.product_attribute_groups AS g
    WHERE g.id = p_group_id AND g.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '属性分组不存在');
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.product_attributes AS a
        WHERE a.tenant_id = p_tenant_id AND a.group_id = p_group_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '该分组下存在属性定义，无法删除');
    END IF;
    DELETE FROM cbos.product_attribute_groups AS g WHERE g.id = p_group_id AND g.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_group_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_attribute_list(
    p_tenant_id bigint,
    p_group_id bigint,
    p_keyword text,
    p_status integer
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(listed.item ORDER BY listed.sort, listed.id), '[]'::jsonb)
    FROM (
        SELECT
            a.sort,
            a.id,
            jsonb_build_object(
                'id', a.id,
                'groupId', a.group_id,
                'name', a.name,
                'inputType', a.input_type,
                'isRequired', a.is_required,
                'sort', a.sort,
                'status', a.status,
                'remark', a.remark,
                'presetValues', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', v.id,
                        'attributeId', v.attribute_id,
                        'value', v.value,
                        'sort', v.sort,
                        'status', v.status,
                        'createdAt', to_char(v.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                        'updatedAt', to_char(v.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                    ) ORDER BY v.sort, v.id)
                    FROM cbos.product_attribute_values AS v
                    WHERE v.tenant_id = a.tenant_id AND v.attribute_id = a.id
                ), '[]'::jsonb),
                'createdAt', to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'updatedAt', to_char(a.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) AS item
        FROM cbos.product_attributes AS a
        WHERE a.tenant_id = p_tenant_id
          AND (p_group_id IS NULL OR a.group_id = p_group_id)
          AND (COALESCE(p_keyword, '') = '' OR position(lower(p_keyword) IN lower(a.name)) > 0)
          AND (p_status IS NULL OR a.status = p_status)
    ) AS listed
$$;

CREATE OR REPLACE FUNCTION public.product_attribute_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_group_id BIGINT := COALESCE(NULLIF(p_payload->>'groupId', '')::bigint, 0);
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_input_type TEXT := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'inputType', '')), ''), 'input');
    v_is_required BOOLEAN := COALESCE(NULLIF(p_payload->>'isRequired', '')::boolean, FALSE);
    v_sort INTEGER := COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0);
    v_status INTEGER := COALESCE(NULLIF(p_payload->>'status', '')::integer, 1);
    v_remark TEXT := NULLIF(btrim(COALESCE(p_payload->>'remark', '')), '');
    v_new_id BIGINT;
BEGIN
    IF v_name = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '属性名称不能为空');
    END IF;
    IF v_input_type NOT IN ('input', 'single', 'multi') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '属性输入类型不合法');
    END IF;
    IF v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '属性状态不合法');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.product_attribute_groups AS g
        WHERE g.id = v_group_id AND g.tenant_id = p_tenant_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '所属属性分组不存在');
    END IF;
    IF v_id > 0 THEN
        PERFORM 1 FROM cbos.product_attributes AS a
        WHERE a.id = v_id AND a.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '属性定义不存在');
        END IF;
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.product_attributes AS a
        WHERE a.tenant_id = p_tenant_id AND a.group_id = v_group_id
          AND a.name = v_name AND a.id <> v_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '同分组下属性名称已存在');
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.product_attributes AS a
        SET group_id = v_group_id, name = v_name, input_type = v_input_type,
            is_required = v_is_required, sort = v_sort, status = v_status,
            remark = v_remark, updated_at = NOW()
        WHERE a.id = v_id AND a.tenant_id = p_tenant_id;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.product_attributes
            (tenant_id, group_id, name, input_type, is_required, sort, status, remark)
        VALUES (p_tenant_id, v_group_id, v_name, v_input_type, v_is_required, v_sort, v_status, v_remark)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_attribute_delete(p_tenant_id bigint, p_attribute_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_count INTEGER := 0;
BEGIN
    PERFORM 1 FROM cbos.product_attributes AS a
    WHERE a.id = p_attribute_id AND a.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '属性定义不存在');
    END IF;
    SELECT COUNT(*)::integer INTO v_count FROM cbos.product_spu_attributes AS s
    WHERE s.tenant_id = p_tenant_id AND s.attribute_id = p_attribute_id;
    IF v_count > 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION',
            'message', '该属性已被 ' || v_count || ' 个商品使用，无法删除');
    END IF;
    DELETE FROM cbos.product_attributes AS a WHERE a.id = p_attribute_id AND a.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_attribute_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_attribute_value_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_attribute_id BIGINT := COALESCE(NULLIF(p_payload->>'attributeId', '')::bigint, 0);
    v_value TEXT := btrim(COALESCE(p_payload->>'value', ''));
    v_sort INTEGER := COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0);
    v_status INTEGER := COALESCE(NULLIF(p_payload->>'status', '')::integer, 1);
    v_new_id BIGINT;
BEGIN
    IF v_value = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '预设值不能为空');
    END IF;
    IF v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '预设值状态不合法');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.product_attributes AS a
        WHERE a.id = v_attribute_id AND a.tenant_id = p_tenant_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '所属属性定义不存在');
    END IF;
    IF v_id > 0 THEN
        PERFORM 1 FROM cbos.product_attribute_values AS v
        WHERE v.id = v_id AND v.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '预设值不存在');
        END IF;
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.product_attribute_values AS v
        WHERE v.tenant_id = p_tenant_id AND v.attribute_id = v_attribute_id
          AND v.value = v_value AND v.id <> v_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '同属性下预设值已存在');
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.product_attribute_values AS v
        SET value = v_value, sort = v_sort, status = v_status, updated_at = NOW()
        WHERE v.id = v_id AND v.tenant_id = p_tenant_id;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.product_attribute_values (tenant_id, attribute_id, value, sort, status)
        VALUES (p_tenant_id, v_attribute_id, v_value, v_sort, v_status)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_attribute_value_delete(p_tenant_id bigint, p_value_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_row cbos.product_attribute_values%ROWTYPE;
    v_count INTEGER := 0;
BEGIN
    SELECT * INTO v_row FROM cbos.product_attribute_values AS v
    WHERE v.id = p_value_id AND v.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '预设值不存在');
    END IF;
    SELECT COUNT(*)::integer INTO v_count FROM cbos.product_spu_attributes AS s
    WHERE s.tenant_id = p_tenant_id AND s.attribute_id = v_row.attribute_id AND s.value = v_row.value;
    IF v_count > 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION',
            'message', '该预设值已被 ' || v_count || ' 个商品使用，无法删除');
    END IF;
    DELETE FROM cbos.product_attribute_values AS v WHERE v.id = p_value_id AND v.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_value_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_category_attribute_list(p_tenant_id bigint, p_category_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH RECURSIVE chain AS (
        SELECT c.id, c.parent_id FROM cbos.product_categories AS c
        WHERE c.tenant_id = p_tenant_id AND c.id = p_category_id
        UNION ALL
        SELECT c.id, c.parent_id FROM cbos.product_categories AS c
        JOIN chain AS ch ON c.id = ch.parent_id
        WHERE c.tenant_id = p_tenant_id
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', ca.id,
        'categoryId', ca.category_id,
        'attributeId', ca.attribute_id,
        'attributeName', a.name,
        'inputType', a.input_type,
        'isRequired', ca.is_required,
        'sort', ca.sort,
        'createdAt', to_char(ca.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(ca.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY ca.sort, ca.id), '[]'::jsonb)
    FROM cbos.product_category_attributes AS ca
    JOIN chain AS ch ON ch.id = ca.category_id
    JOIN cbos.product_attributes AS a ON a.id = ca.attribute_id
    WHERE ca.tenant_id = p_tenant_id
$$;

CREATE OR REPLACE FUNCTION public.product_category_attribute_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_category_id BIGINT := COALESCE(NULLIF(p_payload->>'categoryId', '')::bigint, 0);
    v_attribute_id BIGINT := COALESCE(NULLIF(p_payload->>'attributeId', '')::bigint, 0);
    v_is_required BOOLEAN := COALESCE(NULLIF(p_payload->>'isRequired', '')::boolean, FALSE);
    v_sort INTEGER := COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0);
    v_new_id BIGINT;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM cbos.product_categories AS c
        WHERE c.id = v_category_id AND c.tenant_id = p_tenant_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '分类不存在');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.product_attributes AS a
        WHERE a.id = v_attribute_id AND a.tenant_id = p_tenant_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '属性定义不存在');
    END IF;
    IF v_id > 0 THEN
        PERFORM 1 FROM cbos.product_category_attributes AS ca
        WHERE ca.id = v_id AND ca.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '分类属性绑定不存在');
        END IF;
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.product_category_attributes AS ca
        WHERE ca.tenant_id = p_tenant_id AND ca.category_id = v_category_id
          AND ca.attribute_id = v_attribute_id AND ca.id <> v_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '该分类下已绑定此属性');
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.product_category_attributes AS ca
        SET is_required = v_is_required, sort = v_sort, updated_at = NOW()
        WHERE ca.id = v_id AND ca.tenant_id = p_tenant_id;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.product_category_attributes
            (tenant_id, category_id, attribute_id, is_required, sort)
        VALUES (p_tenant_id, v_category_id, v_attribute_id, v_is_required, v_sort)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_category_attribute_delete(p_tenant_id bigint, p_binding_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    DELETE FROM cbos.product_category_attributes AS ca
    WHERE ca.id = p_binding_id AND ca.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '分类属性绑定不存在');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_binding_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_spu_attribute_list(p_tenant_id bigint, p_spu_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', a.id,
        'spuId', a.spu_id,
        'attributeId', a.attribute_id,
        'value', a.value,
        'createdAt', to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(a.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY a.id), '[]'::jsonb)
    FROM cbos.product_spu_attributes AS a
    WHERE a.tenant_id = p_tenant_id AND a.spu_id = p_spu_id
$$;

CREATE OR REPLACE FUNCTION public.product_spu_attribute_set(
    p_tenant_id bigint,
    p_spu_id bigint,
    p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_item jsonb;
    v_attribute_id BIGINT;
    v_value TEXT;
BEGIN
    PERFORM 1 FROM cbos.products AS p
    WHERE p.id = p_spu_id AND p.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '商品不存在');
    END IF;
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '属性值列表格式不合法');
    END IF;
    -- 先整体校验再写入，避免校验失败时产生部分删除
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
        v_attribute_id := NULLIF(v_item->>'attributeId', '')::bigint;
        v_value := btrim(COALESCE(v_item->>'value', ''));
        IF v_attribute_id IS NULL OR v_value = '' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '属性或属性值不能为空');
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM cbos.product_attributes AS a
            WHERE a.id = v_attribute_id AND a.tenant_id = p_tenant_id
        ) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '属性定义不存在');
        END IF;
    END LOOP;
    DELETE FROM cbos.product_spu_attributes AS a
    WHERE a.tenant_id = p_tenant_id AND a.spu_id = p_spu_id;
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
        v_attribute_id := NULLIF(v_item->>'attributeId', '')::bigint;
        v_value := btrim(COALESCE(v_item->>'value', ''));
        INSERT INTO cbos.product_spu_attributes (tenant_id, spu_id, attribute_id, value)
        VALUES (p_tenant_id, p_spu_id, v_attribute_id, v_value)
        ON CONFLICT (tenant_id, spu_id, attribute_id)
        DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('count', jsonb_array_length(p_items)));
END;
$$;

-- ----------------------------------------------------------------------------
-- 商品（SPU）
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.product_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_page INTEGER := GREATEST(COALESCE(NULLIF(p_query->>'page', '')::integer, 1), 1);
    v_page_size INTEGER := LEAST(GREATEST(COALESCE(NULLIF(p_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_keyword TEXT := btrim(COALESCE(p_query->>'keyword', ''));
    v_category_id BIGINT := NULLIF(p_query->>'categoryId', '')::bigint;
    v_brand_id BIGINT := NULLIF(p_query->>'brandId', '')::bigint;
    v_has_status BOOLEAN := (p_query ? 'status') AND NULLIF(p_query->>'status', '') IS NOT NULL;
    v_status INTEGER := CASE WHEN v_has_status THEN (p_query->>'status')::integer ELSE NULL END;
    v_sort_by TEXT := COALESCE(NULLIF(p_query->>'sortBy', ''), 'sort');
    v_dir TEXT := CASE WHEN lower(COALESCE(p_query->>'sortOrder', 'asc')) = 'desc' THEN 'desc' ELSE 'asc' END;
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT
            p.*,
            c.name AS category_name,
            b.name AS brand_name,
            COALESCE((
                SELECT SUM(s.stock)::integer FROM cbos.product_skus AS s
                WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id
            ), 0) AS stock_total,
            (
                SELECT COUNT(*)::integer FROM cbos.product_skus AS s
                WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id
            ) AS sku_count
        FROM cbos.products AS p
        LEFT JOIN cbos.product_categories AS c ON c.id = p.category_id AND c.tenant_id = p.tenant_id
        LEFT JOIN cbos.product_brands AS b ON b.id = p.brand_id AND b.tenant_id = p.tenant_id
        WHERE p.tenant_id = p_tenant_id
          AND ((NOT v_has_status AND p.status <> -1) OR (v_has_status AND p.status = v_status))
          AND (v_category_id IS NULL OR p.category_id = v_category_id)
          AND (v_brand_id IS NULL OR p.brand_id = v_brand_id)
          AND (v_keyword = ''
               OR position(lower(v_keyword) IN lower(p.title)) > 0
               OR position(lower(v_keyword) IN lower(COALESCE(p.code, ''))) > 0)
    ),
    paged AS (
        SELECT
            f.*,
            row_number() OVER (ORDER BY
                CASE WHEN v_sort_by = 'suggestPrice' AND v_dir = 'asc' THEN f.suggest_price_cents END ASC NULLS LAST,
                CASE WHEN v_sort_by = 'suggestPrice' AND v_dir = 'desc' THEN f.suggest_price_cents END DESC NULLS LAST,
                CASE WHEN v_sort_by = 'title' AND v_dir = 'asc' THEN lower(f.title) END ASC NULLS LAST,
                CASE WHEN v_sort_by = 'title' AND v_dir = 'desc' THEN lower(f.title) END DESC NULLS LAST,
                CASE WHEN v_sort_by = 'createdAt' AND v_dir = 'asc' THEN f.created_at END ASC NULLS LAST,
                CASE WHEN v_sort_by = 'createdAt' AND v_dir = 'desc' THEN f.created_at END DESC NULLS LAST,
                CASE WHEN v_sort_by NOT IN ('suggestPrice', 'title', 'createdAt') AND v_dir = 'desc' THEN f.sort END DESC NULLS LAST,
                CASE WHEN v_sort_by NOT IN ('suggestPrice', 'title', 'createdAt') AND v_dir = 'asc' THEN f.sort END ASC NULLS LAST,
                f.id DESC
            ) AS rn
        FROM filtered AS f
        ORDER BY
            CASE WHEN v_sort_by = 'suggestPrice' AND v_dir = 'asc' THEN f.suggest_price_cents END ASC NULLS LAST,
            CASE WHEN v_sort_by = 'suggestPrice' AND v_dir = 'desc' THEN f.suggest_price_cents END DESC NULLS LAST,
            CASE WHEN v_sort_by = 'title' AND v_dir = 'asc' THEN lower(f.title) END ASC NULLS LAST,
            CASE WHEN v_sort_by = 'title' AND v_dir = 'desc' THEN lower(f.title) END DESC NULLS LAST,
            CASE WHEN v_sort_by = 'createdAt' AND v_dir = 'asc' THEN f.created_at END ASC NULLS LAST,
            CASE WHEN v_sort_by = 'createdAt' AND v_dir = 'desc' THEN f.created_at END DESC NULLS LAST,
            CASE WHEN v_sort_by NOT IN ('suggestPrice', 'title', 'createdAt') AND v_dir = 'desc' THEN f.sort END DESC NULLS LAST,
            CASE WHEN v_sort_by NOT IN ('suggestPrice', 'title', 'createdAt') AND v_dir = 'asc' THEN f.sort END ASC NULLS LAST,
            f.id DESC
        LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', p.id,
                'title', p.title,
                'code', p.code,
                'categoryId', p.category_id,
                'categoryName', p.category_name,
                'brandId', p.brand_id,
                'brandName', p.brand_name,
                'summary', p.summary,
                'suggestPriceCents', p.suggest_price_cents,
                'hasSku', p.has_sku,
                'cover', p.cover,
                'images', COALESCE(p.images, '[]'::jsonb),
                'status', p.status,
                'mallVisible', p.mall_visible,
                'mallChannel', p.mall_channel,
                'sort', p.sort,
                'stock', p.stock_total,
                'skuCount', p.sku_count,
                'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'updatedAt', to_char(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY p.rn)
            FROM paged AS p
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.product_get(p_tenant_id bigint, p_spu_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', p.id,
        'title', p.title,
        'code', p.code,
        'categoryId', p.category_id,
        'categoryName', c.name,
        'brandId', p.brand_id,
        'brandName', b.name,
        'summary', p.summary,
        'details', p.details,
        'suggestPriceCents', p.suggest_price_cents,
        'hasSku', p.has_sku,
        'cover', p.cover,
        'images', COALESCE(p.images, '[]'::jsonb),
        'status', p.status,
        'mallVisible', p.mall_visible,
        'mallChannel', p.mall_channel,
        'sort', p.sort,
        'stock', COALESCE((
            SELECT SUM(s.stock)::integer FROM cbos.product_skus AS s
            WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id
        ), 0),
        'skuCount', (
            SELECT COUNT(*)::integer FROM cbos.product_skus AS s
            WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id
        ),
        'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'skus', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', s.id,
                'spuId', s.spu_id,
                'specName', s.spec_name,
                'specValue', s.spec_value::text,
                'priceCents', s.price_cents,
                'stock', s.stock,
                'code', s.code,
                'image', s.image,
                'status', s.status,
                'createdAt', to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'updatedAt', to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY s.id)
            FROM cbos.product_skus AS s
            WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id
        ), '[]'::jsonb),
        'attributes', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', a.id,
                'spuId', a.spu_id,
                'attributeId', a.attribute_id,
                'value', a.value,
                'createdAt', to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'updatedAt', to_char(a.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY a.id)
            FROM cbos.product_spu_attributes AS a
            WHERE a.tenant_id = p.tenant_id AND a.spu_id = p.id
        ), '[]'::jsonb)
    )
    FROM cbos.products AS p
    LEFT JOIN cbos.product_categories AS c ON c.id = p.category_id AND c.tenant_id = p.tenant_id
    LEFT JOIN cbos.product_brands AS b ON b.id = p.brand_id AND b.tenant_id = p.tenant_id
    WHERE p.tenant_id = p_tenant_id AND p.id = p_spu_id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.product_upsert(p_tenant_id bigint, p_operator text, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_old cbos.products%ROWTYPE;
    v_title TEXT := btrim(COALESCE(p_payload->>'title', ''));
    v_category_id BIGINT;
    v_brand_id BIGINT;
    v_code TEXT;
    v_summary TEXT;
    v_details TEXT;
    v_suggest BIGINT;
    v_has_sku BOOLEAN;
    v_cover TEXT;
    v_images JSONB;
    v_sort INTEGER;
    v_status INTEGER;
    v_mall_visible BOOLEAN;
    v_mall_channel TEXT;
    v_new_id BIGINT;
BEGIN
    IF v_title = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品标题不能为空');
    END IF;
    IF v_id > 0 THEN
        SELECT * INTO v_old FROM cbos.products AS p
        WHERE p.id = v_id AND p.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '商品不存在');
        END IF;
    END IF;
    IF v_id > 0 THEN
        v_category_id := CASE WHEN p_payload ? 'categoryId'
            THEN NULLIF(p_payload->>'categoryId', '')::bigint ELSE v_old.category_id END;
        v_brand_id := CASE WHEN p_payload ? 'brandId'
            THEN NULLIF(p_payload->>'brandId', '')::bigint ELSE v_old.brand_id END;
        v_code := CASE WHEN p_payload ? 'code'
            THEN NULLIF(btrim(COALESCE(p_payload->>'code', '')), '') ELSE v_old.code END;
        v_summary := CASE WHEN p_payload ? 'summary'
            THEN NULLIF(btrim(COALESCE(p_payload->>'summary', '')), '') ELSE v_old.summary END;
        v_details := CASE WHEN p_payload ? 'details'
            THEN NULLIF(COALESCE(p_payload->>'details', ''), '') ELSE v_old.details END;
        v_suggest := CASE WHEN p_payload ? 'suggestPriceCents'
            THEN COALESCE(NULLIF(p_payload->>'suggestPriceCents', '')::bigint, 0) ELSE v_old.suggest_price_cents END;
        v_has_sku := CASE WHEN p_payload ? 'hasSku'
            THEN COALESCE(NULLIF(p_payload->>'hasSku', '')::boolean, FALSE) ELSE v_old.has_sku END;
        v_cover := CASE WHEN p_payload ? 'cover'
            THEN NULLIF(btrim(COALESCE(p_payload->>'cover', '')), '') ELSE v_old.cover END;
        v_images := CASE WHEN p_payload ? 'images'
            THEN COALESCE(p_payload->'images', '[]'::jsonb) ELSE v_old.images END;
        v_sort := CASE WHEN p_payload ? 'sort'
            THEN COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0) ELSE v_old.sort END;
        v_status := CASE WHEN p_payload ? 'status'
            THEN COALESCE(NULLIF(p_payload->>'status', '')::integer, 1) ELSE v_old.status END;
        v_mall_visible := CASE WHEN p_payload ? 'mallVisible'
            THEN COALESCE(NULLIF(p_payload->>'mallVisible', '')::boolean, FALSE) ELSE v_old.mall_visible END;
        v_mall_channel := CASE WHEN p_payload ? 'mallChannel'
            THEN COALESCE(NULLIF(p_payload->>'mallChannel', ''), 'GENERAL') ELSE v_old.mall_channel END;
    ELSE
        v_category_id := NULLIF(p_payload->>'categoryId', '')::bigint;
        v_brand_id := NULLIF(p_payload->>'brandId', '')::bigint;
        v_code := NULLIF(btrim(COALESCE(p_payload->>'code', '')), '');
        v_summary := NULLIF(btrim(COALESCE(p_payload->>'summary', '')), '');
        v_details := NULLIF(COALESCE(p_payload->>'details', ''), '');
        v_suggest := COALESCE(NULLIF(p_payload->>'suggestPriceCents', '')::bigint, 0);
        v_has_sku := COALESCE(NULLIF(p_payload->>'hasSku', '')::boolean, FALSE);
        v_cover := NULLIF(btrim(COALESCE(p_payload->>'cover', '')), '');
        v_images := COALESCE(p_payload->'images', '[]'::jsonb);
        v_sort := COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0);
        v_status := COALESCE(NULLIF(p_payload->>'status', '')::integer, 1);
        v_mall_visible := COALESCE(NULLIF(p_payload->>'mallVisible', '')::boolean, FALSE);
        v_mall_channel := COALESCE(NULLIF(p_payload->>'mallChannel', ''), 'GENERAL');
    END IF;
    IF v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品状态不合法');
    END IF;
    IF v_mall_channel NOT IN ('GENERAL', 'SEASONAL', 'CUSTOM') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品商城频道不合法');
    END IF;
    IF v_suggest < 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '建议售价不能为负');
    END IF;
    IF v_category_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM cbos.product_categories AS c
        WHERE c.id = v_category_id AND c.tenant_id = p_tenant_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品分类不存在');
    END IF;
    IF v_brand_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM cbos.product_brands AS b
        WHERE b.id = v_brand_id AND b.tenant_id = p_tenant_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品品牌不存在');
    END IF;
    IF v_code IS NOT NULL AND EXISTS (
        SELECT 1 FROM cbos.products AS p
        WHERE p.tenant_id = p_tenant_id AND p.code = v_code AND p.id <> v_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '商品编码已存在');
    END IF;
    IF jsonb_typeof(v_images) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品图片格式不合法');
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.products AS p
        SET category_id = v_category_id, brand_id = v_brand_id, code = v_code, title = v_title,
            summary = v_summary, details = v_details, suggest_price_cents = v_suggest, has_sku = v_has_sku,
            cover = v_cover, images = v_images, mall_visible = v_mall_visible, mall_channel = v_mall_channel, sort = v_sort, status = v_status, updated_at = NOW()
        WHERE p.id = v_id AND p.tenant_id = p_tenant_id;
        IF v_suggest IS DISTINCT FROM v_old.suggest_price_cents THEN
            INSERT INTO cbos.product_price_logs (tenant_id, spu_id, old_price_cents, new_price_cents, operator)
            VALUES (p_tenant_id, v_id, v_old.suggest_price_cents, v_suggest, NULLIF(p_operator, ''));
        END IF;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.products
            (tenant_id, category_id, brand_id, code, title, summary, details, suggest_price_cents,
             has_sku, cover, images, mall_visible, mall_channel, status, sort)
        VALUES (p_tenant_id, v_category_id, v_brand_id, v_code, v_title, v_summary, v_details,
                v_suggest, v_has_sku, v_cover, v_images, v_mall_visible, v_mall_channel, v_status, v_sort)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_delete(p_tenant_id bigint, p_spu_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    PERFORM 1 FROM cbos.products AS p
    WHERE p.id = p_spu_id AND p.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '商品不存在');
    END IF;
    UPDATE cbos.products AS p SET status = -1, updated_at = NOW()
    WHERE p.id = p_spu_id AND p.tenant_id = p_tenant_id;
    UPDATE cbos.product_skus AS s SET status = 0, updated_at = NOW()
    WHERE s.tenant_id = p_tenant_id AND s.spu_id = p_spu_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_spu_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_status(p_tenant_id bigint, p_spu_id bigint, p_status integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    IF p_status IS NULL OR p_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品状态不合法');
    END IF;
    PERFORM 1 FROM cbos.products AS p
    WHERE p.id = p_spu_id AND p.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '商品不存在');
    END IF;
    UPDATE cbos.products AS p SET status = p_status, updated_at = NOW()
    WHERE p.id = p_spu_id AND p.tenant_id = p_tenant_id;
    UPDATE cbos.product_skus AS s SET status = p_status, updated_at = NOW()
    WHERE s.tenant_id = p_tenant_id AND s.spu_id = p_spu_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_spu_id, 'status', p_status));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_clone(p_tenant_id bigint, p_spu_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_src cbos.products%ROWTYPE;
    v_new_id BIGINT;
BEGIN
    SELECT * INTO v_src FROM cbos.products AS p
    WHERE p.id = p_spu_id AND p.tenant_id = p_tenant_id AND p.status <> -1 FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '商品不存在');
    END IF;
    INSERT INTO cbos.products
        (tenant_id, category_id, brand_id, code, title, summary, details, suggest_price_cents,
         has_sku, cover, images, mall_visible, mall_channel, status, sort)
    VALUES (p_tenant_id, v_src.category_id, v_src.brand_id, NULL, v_src.title || '（副本）',
            v_src.summary, v_src.details, v_src.suggest_price_cents, v_src.has_sku, v_src.cover,
            v_src.images, v_src.mall_visible, v_src.mall_channel, 0, v_src.sort)
    RETURNING id INTO v_new_id;
    INSERT INTO cbos.product_spu_attributes (tenant_id, spu_id, attribute_id, value)
    SELECT p_tenant_id, v_new_id, a.attribute_id, a.value
    FROM cbos.product_spu_attributes AS a
    WHERE a.tenant_id = p_tenant_id AND a.spu_id = p_spu_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_price_logs(
    p_tenant_id bigint,
    p_spu_id bigint,
    p_page integer,
    p_page_size integer
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH filtered AS (
        SELECT l.* FROM cbos.product_price_logs AS l
        WHERE l.tenant_id = p_tenant_id AND l.spu_id = p_spu_id
    ),
    safe AS (
        SELECT * FROM filtered
        ORDER BY created_at DESC, id DESC
        LIMIT LEAST(GREATEST(COALESCE(p_page_size, 20), 1), 100)
        OFFSET GREATEST(COALESCE(p_page, 1) - 1, 0) * LEAST(GREATEST(COALESCE(p_page_size, 20), 1), 100)
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', l.id,
                'spuId', l.spu_id,
                'oldPriceCents', l.old_price_cents,
                'newPriceCents', l.new_price_cents,
                'operator', l.operator,
                'createdAt', to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY l.created_at DESC, l.id DESC)
            FROM safe AS l
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered)
    )
$$;

-- ----------------------------------------------------------------------------
-- SKU
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.product_sku_batch_replace(
    p_tenant_id bigint,
    p_spu_id bigint,
    p_operator text,
    p_skus jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_item jsonb;
    v_id BIGINT;
    v_code TEXT;
    v_price BIGINT;
    v_stock INTEGER;
    v_spec_value JSONB;
    v_old_price_cents BIGINT;
    v_old_stock INTEGER;
BEGIN
    PERFORM 1 FROM cbos.products AS p
    WHERE p.id = p_spu_id AND p.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '商品不存在');
    END IF;
    IF p_skus IS NULL OR jsonb_typeof(p_skus) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', 'SKU 列表格式不合法');
    END IF;
    IF EXISTS (
        SELECT 1 FROM (
            SELECT btrim(COALESCE(e->>'code', '')) AS code
            FROM jsonb_array_elements(p_skus) AS e
            WHERE btrim(COALESCE(e->>'code', '')) <> ''
            GROUP BY 1 HAVING COUNT(*) > 1
        ) AS duplicated
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '同一批次 SKU 编码不能重复');
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.product_skus AS s
        JOIN jsonb_array_elements(p_skus) AS e
          ON s.code = NULLIF(btrim(COALESCE(e->>'code', '')), '')
        WHERE s.tenant_id = p_tenant_id AND s.spu_id <> p_spu_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', 'SKU 编码已存在');
    END IF;
    IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_skus) AS e
        WHERE NULLIF(e->>'id', '') IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM cbos.product_skus AS s
            WHERE s.id = (e->>'id')::bigint AND s.spu_id = p_spu_id AND s.tenant_id = p_tenant_id
        )
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', 'SKU 不存在或不属于当前商品');
    END IF;
    -- 删除不再保留的旧 SKU；保留带 id 的 SKU 以维持库存流水关联
    DELETE FROM cbos.product_skus AS s
    WHERE s.tenant_id = p_tenant_id AND s.spu_id = p_spu_id
      AND NOT (s.id IN (
          SELECT NULLIF(e->>'id', '')::bigint
          FROM jsonb_array_elements(p_skus) AS e
          WHERE NULLIF(e->>'id', '') IS NOT NULL
      ));
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_skus) LOOP
        v_id := COALESCE(NULLIF(v_item->>'id', '')::bigint, 0);
        v_code := NULLIF(btrim(COALESCE(v_item->>'code', '')), '');
        v_price := COALESCE(NULLIF(v_item->>'priceCents', '')::bigint, 0);
        v_stock := GREATEST(COALESCE(NULLIF(v_item->>'stock', '')::integer, 0), 0);
        v_spec_value := COALESCE(NULLIF(v_item->>'specValue', '')::jsonb, '{}'::jsonb);
        IF v_id > 0 THEN
            SELECT s.price_cents, s.stock INTO v_old_price_cents, v_old_stock
            FROM cbos.product_skus AS s
            WHERE s.id = v_id AND s.tenant_id = p_tenant_id FOR UPDATE;
            UPDATE cbos.product_skus AS s
            SET spec_name = COALESCE(v_item->>'specName', ''), spec_value = v_spec_value,
                price_cents = v_price, stock = v_stock, code = v_code,
                image = NULLIF(v_item->>'image', ''), updated_at = NOW()
            WHERE s.id = v_id AND s.tenant_id = p_tenant_id;
            IF v_stock <> v_old_stock THEN
                INSERT INTO cbos.product_stock_logs
                    (tenant_id, sku_id, sku_code, "before", "after", change, type, remark, operator)
                VALUES (p_tenant_id, v_id, v_code, v_old_stock, v_stock, v_stock - v_old_stock,
                        4, '商品编辑调整库存', NULLIF(p_operator, ''));
            END IF;
        ELSE
            INSERT INTO cbos.product_skus
                (tenant_id, spu_id, spec_name, spec_value, price_cents, stock, code, image, status)
            VALUES (p_tenant_id, p_spu_id, COALESCE(v_item->>'specName', ''), v_spec_value,
                    v_price, v_stock, v_code, NULLIF(v_item->>'image', ''), 1)
            RETURNING id INTO v_id;
            IF v_stock > 0 THEN
                INSERT INTO cbos.product_stock_logs
                    (tenant_id, sku_id, sku_code, "before", "after", change, type, remark, operator)
                VALUES (p_tenant_id, v_id, v_code, 0, v_stock, v_stock, 4,
                        '新建 SKU 初始库存', NULLIF(p_operator, ''));
            END IF;
        END IF;
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('count', jsonb_array_length(p_skus)));
END;
$$;

-- ----------------------------------------------------------------------------
-- 库存
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.product_stock_lookup(
    p_tenant_id bigint,
    p_sku_id bigint,
    p_code text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_sku cbos.product_skus%ROWTYPE;
BEGIN
    IF p_sku_id IS NOT NULL THEN
        SELECT * INTO v_sku FROM cbos.product_skus AS s
        WHERE s.id = p_sku_id AND s.tenant_id = p_tenant_id LIMIT 1;
    ELSIF COALESCE(p_code, '') <> '' THEN
        SELECT * INTO v_sku FROM cbos.product_skus AS s
        WHERE s.code = p_code AND s.tenant_id = p_tenant_id LIMIT 1;
    END IF;
    IF v_sku.id IS NULL THEN
        RETURN NULL;
    END IF;
    RETURN jsonb_build_object(
        'skuStock', jsonb_build_object(
            'id', v_sku.id,
            'stock', v_sku.stock,
            'code', v_sku.code,
            'specName', v_sku.spec_name,
            'specValue', v_sku.spec_value::text
        ),
        'spu', (
            SELECT jsonb_build_object(
                'id', p.id,
                'title', p.title,
                'skus', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', s.id,
                        'spuId', s.spu_id,
                        'specName', s.spec_name,
                        'specValue', s.spec_value::text,
                        'priceCents', s.price_cents,
                        'stock', s.stock,
                        'code', s.code
                    ) ORDER BY s.id)
                    FROM cbos.product_skus AS s
                    WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id
                ), '[]'::jsonb)
            )
            FROM cbos.products AS p
            WHERE p.id = v_sku.spu_id AND p.tenant_id = p_tenant_id
        ),
        'matchedSku', jsonb_build_object(
            'id', v_sku.id,
            'spuId', v_sku.spu_id,
            'specName', v_sku.spec_name,
            'specValue', v_sku.spec_value::text,
            'priceCents', v_sku.price_cents,
            'stock', v_sku.stock,
            'code', v_sku.code
        )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.product_stock_logs(
    p_tenant_id bigint,
    p_sku_id bigint,
    p_page integer,
    p_page_size integer
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH filtered AS (
        SELECT l.* FROM cbos.product_stock_logs AS l
        WHERE l.tenant_id = p_tenant_id AND (p_sku_id IS NULL OR l.sku_id = p_sku_id)
    ),
    safe AS (
        SELECT * FROM filtered
        ORDER BY created_at DESC, id DESC
        LIMIT LEAST(GREATEST(COALESCE(p_page_size, 20), 1), 100)
        OFFSET GREATEST(COALESCE(p_page, 1) - 1, 0) * LEAST(GREATEST(COALESCE(p_page_size, 20), 1), 100)
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', l.id,
                'skuId', l.sku_id,
                'skuCode', l.sku_code,
                'before', l."before",
                'after', l."after",
                'change', l.change,
                'type', l.type,
                'refId', l.ref_id,
                'remark', l.remark,
                'operator', l.operator,
                'createdAt', to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY l.created_at DESC, l.id DESC)
            FROM safe AS l
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered)
    )
$$;

CREATE OR REPLACE FUNCTION public.product_stock_in(
    p_tenant_id bigint,
    p_sku_id bigint,
    p_quantity integer,
    p_remark text,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_sku cbos.product_skus%ROWTYPE;
    v_after INTEGER;
BEGIN
    IF p_quantity IS NULL OR p_quantity <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '入库数量必须大于 0');
    END IF;
    SELECT * INTO v_sku FROM cbos.product_skus AS s
    WHERE s.id = p_sku_id AND s.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'SKU 不存在');
    END IF;
    UPDATE cbos.product_skus AS s
    SET stock = s.stock + p_quantity, updated_at = NOW()
    WHERE s.id = p_sku_id AND s.tenant_id = p_tenant_id
    RETURNING s.stock INTO v_after;
    INSERT INTO cbos.product_stock_logs
        (tenant_id, sku_id, sku_code, "before", "after", change, type, remark, operator)
    VALUES (p_tenant_id, p_sku_id, v_sku.code, v_after - p_quantity, v_after, p_quantity, 1,
            NULLIF(btrim(COALESCE(p_remark, '')), ''), NULLIF(btrim(COALESCE(p_operator, '')), ''));
    RETURN jsonb_build_object('ok', true, 'data',
        jsonb_build_object('id', p_sku_id, 'stock', v_after, 'code', v_sku.code));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_stock_adjust(
    p_tenant_id bigint,
    p_sku_id bigint,
    p_quantity integer,
    p_remark text,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_sku cbos.product_skus%ROWTYPE;
    v_after INTEGER;
BEGIN
    IF p_quantity IS NULL OR p_quantity = 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '调整数量不能为 0');
    END IF;
    SELECT * INTO v_sku FROM cbos.product_skus AS s
    WHERE s.id = p_sku_id AND s.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'SKU 不存在');
    END IF;
    IF v_sku.stock + p_quantity < 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '调整后库存不能为负数');
    END IF;
    UPDATE cbos.product_skus AS s
    SET stock = s.stock + p_quantity, updated_at = NOW()
    WHERE s.id = p_sku_id AND s.tenant_id = p_tenant_id
    RETURNING s.stock INTO v_after;
    INSERT INTO cbos.product_stock_logs
        (tenant_id, sku_id, sku_code, "before", "after", change, type, remark, operator)
    VALUES (p_tenant_id, p_sku_id, v_sku.code, v_after - p_quantity, v_after, p_quantity, 4,
            NULLIF(btrim(COALESCE(p_remark, '')), ''), NULLIF(btrim(COALESCE(p_operator, '')), ''));
    RETURN jsonb_build_object('ok', true, 'data',
        jsonb_build_object('id', p_sku_id, 'stock', v_after, 'code', v_sku.code));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_stock_deduct(
    p_tenant_id bigint,
    p_sku_id bigint,
    p_quantity integer,
    p_ref_id text,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_sku cbos.product_skus%ROWTYPE;
    v_exist cbos.product_stock_logs%ROWTYPE;
    v_after INTEGER;
BEGIN
    IF p_quantity IS NULL OR p_quantity <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '扣减数量必须大于 0');
    END IF;
    IF p_ref_id IS NULL OR btrim(p_ref_id) = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '关联单号不能为空');
    END IF;
    SELECT * INTO v_sku FROM cbos.product_skus AS s
    WHERE s.id = p_sku_id AND s.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'SKU 不存在');
    END IF;
    SELECT * INTO v_exist FROM cbos.product_stock_logs AS l
    WHERE l.tenant_id = p_tenant_id AND l.ref_id = p_ref_id
      AND l.sku_id = p_sku_id AND l.type = 2
    LIMIT 1;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'success', true, 'message', '该单号已扣减，本次为幂等返回', 'stock', v_exist."after"
        ));
    END IF;
    IF v_sku.stock < p_quantity THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION',
            'message', '库存不足：当前 ' || v_sku.stock || '，需扣减 ' || p_quantity);
    END IF;
    UPDATE cbos.product_skus AS s
    SET stock = s.stock - p_quantity, updated_at = NOW()
    WHERE s.id = p_sku_id AND s.tenant_id = p_tenant_id
    RETURNING s.stock INTO v_after;
    INSERT INTO cbos.product_stock_logs
        (tenant_id, sku_id, sku_code, "before", "after", change, type, ref_id, remark, operator)
    VALUES (p_tenant_id, p_sku_id, v_sku.code, v_after + p_quantity, v_after, -p_quantity, 2,
            p_ref_id, '下单出库: ' || p_ref_id, COALESCE(NULLIF(btrim(COALESCE(p_operator, '')), ''), '系统'));
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'success', true, 'message', '扣减成功', 'stock', v_after
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_stock_rollback(p_tenant_id bigint, p_ref_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_log cbos.product_stock_logs%ROWTYPE;
    v_sku cbos.product_skus%ROWTYPE;
    v_change INTEGER;
    v_after INTEGER;
    v_items JSONB := '[]'::jsonb;
BEGIN
    IF p_ref_id IS NULL OR btrim(p_ref_id) = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '关联单号不能为空');
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.product_stock_logs AS l
        WHERE l.tenant_id = p_tenant_id AND l.ref_id = p_ref_id AND l.type = 3
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION',
            'message', 'refId=' || p_ref_id || ' 已回滚，不可重复操作');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.product_stock_logs AS l
        WHERE l.tenant_id = p_tenant_id AND l.ref_id = p_ref_id AND l.type = 2
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND',
            'message', '未找到关联的出库记录: refId=' || p_ref_id);
    END IF;
    FOR v_log IN
        SELECT * FROM cbos.product_stock_logs AS l
        WHERE l.tenant_id = p_tenant_id AND l.ref_id = p_ref_id AND l.type = 2
        ORDER BY l.sku_id
    LOOP
        v_change := abs(v_log.change);
        SELECT * INTO v_sku FROM cbos.product_skus AS s
        WHERE s.id = v_log.sku_id AND s.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            CONTINUE;
        END IF;
        UPDATE cbos.product_skus AS s
        SET stock = s.stock + v_change, updated_at = NOW()
        WHERE s.id = v_log.sku_id AND s.tenant_id = p_tenant_id
        RETURNING s.stock INTO v_after;
        INSERT INTO cbos.product_stock_logs
            (tenant_id, sku_id, sku_code, "before", "after", change, type, ref_id, remark, operator)
        VALUES (p_tenant_id, v_log.sku_id, v_log.sku_code, v_after - v_change, v_after, v_change, 3,
                p_ref_id, '退款回仓: ' || COALESCE(v_log.remark, ''), '系统');
        v_items := v_items || jsonb_build_array(jsonb_build_object(
            'skuId', v_log.sku_id, 'before', v_after - v_change, 'after', v_after, 'change', v_change
        ));
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('items', v_items));
END;
$$;

-- ----------------------------------------------------------------------------
-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.product_category_list(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_category_upsert(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_category_delete(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_brand_list(bigint, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_brand_active(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_brand_upsert(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_brand_delete(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_attribute_group_list(bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_attribute_group_upsert(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_attribute_group_delete(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_attribute_list(bigint, bigint, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_attribute_upsert(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_attribute_delete(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_attribute_value_upsert(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_attribute_value_delete(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_category_attribute_list(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_category_attribute_upsert(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_category_attribute_delete(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_spu_attribute_list(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_spu_attribute_set(bigint, bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_list(bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_get(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_upsert(bigint, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_delete(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_status(bigint, bigint, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_clone(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_price_logs(bigint, bigint, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_sku_batch_replace(bigint, bigint, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_stock_lookup(bigint, bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_stock_logs(bigint, bigint, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_stock_in(bigint, bigint, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_stock_adjust(bigint, bigint, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_stock_deduct(bigint, bigint, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_stock_rollback(bigint, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.product_category_list(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_category_upsert(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_category_delete(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_brand_list(bigint, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_brand_active(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_brand_upsert(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_brand_delete(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_attribute_group_list(bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_attribute_group_upsert(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_attribute_group_delete(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_attribute_list(bigint, bigint, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_attribute_upsert(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_attribute_delete(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_attribute_value_upsert(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_attribute_value_delete(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_category_attribute_list(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_category_attribute_upsert(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_category_attribute_delete(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_spu_attribute_list(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_spu_attribute_set(bigint, bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_list(bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_get(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_upsert(bigint, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_delete(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_status(bigint, bigint, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_clone(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_price_logs(bigint, bigint, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_sku_batch_replace(bigint, bigint, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_stock_lookup(bigint, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_stock_logs(bigint, bigint, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_stock_in(bigint, bigint, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_stock_adjust(bigint, bigint, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_stock_deduct(bigint, bigint, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.product_stock_rollback(bigint, text) TO service_role;
