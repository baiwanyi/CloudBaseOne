-- ============================================================================
-- 0052_amount_cents：商品/订单/场景金额整数分重写（NUMERIC 元 → BIGINT _cents）
--
-- 说明：金额列统一重命名为 *_cents 并转换为整数分；同步重建受影响 RPC 的最终态定义，
--       使订单金额重算、场景价、代理商佣金、SKU 价格与支付单金额读取使用分值。
-- 幂等：列重命名仅在旧列存在时执行（undefined_column 跳过），RPC 均为 CREATE OR REPLACE；
--       已被 0047 迁移放弃的售后模板 upsert/delete 旧函数在此显式删除。
-- 安全：SECURITY DEFINER 函数保留既有 ACL，仅 service_role 可执行。
-- ============================================================================

DO $$
BEGIN
    BEGIN
        ALTER TABLE cbos.products RENAME COLUMN suggest_price TO suggest_price_cents;
        ALTER TABLE cbos.products ALTER COLUMN suggest_price_cents TYPE BIGINT USING round(suggest_price_cents * 100)::bigint;
    EXCEPTION WHEN undefined_column THEN NULL;
    END;
    BEGIN
        ALTER TABLE cbos.product_skus RENAME COLUMN price TO price_cents;
        ALTER TABLE cbos.product_skus ALTER COLUMN price_cents TYPE BIGINT USING round(price_cents * 100)::bigint;
    EXCEPTION WHEN undefined_column THEN NULL;
    END;
    BEGIN
        ALTER TABLE cbos.product_price_logs RENAME COLUMN old_price TO old_price_cents;
        ALTER TABLE cbos.product_price_logs ALTER COLUMN old_price_cents TYPE BIGINT USING round(old_price_cents * 100)::bigint;
    EXCEPTION WHEN undefined_column THEN NULL;
    END;
    BEGIN
        ALTER TABLE cbos.product_price_logs RENAME COLUMN new_price TO new_price_cents;
        ALTER TABLE cbos.product_price_logs ALTER COLUMN new_price_cents TYPE BIGINT USING round(new_price_cents * 100)::bigint;
    EXCEPTION WHEN undefined_column THEN NULL;
    END;
    BEGIN
        ALTER TABLE cbos.orders RENAME COLUMN total_amount TO total_amount_cents;
        ALTER TABLE cbos.orders ALTER COLUMN total_amount_cents TYPE BIGINT USING round(total_amount_cents * 100)::bigint;
    EXCEPTION WHEN undefined_column THEN NULL;
    END;
    BEGIN
        ALTER TABLE cbos.orders RENAME COLUMN paid_amount TO paid_amount_cents;
        ALTER TABLE cbos.orders ALTER COLUMN paid_amount_cents TYPE BIGINT USING round(paid_amount_cents * 100)::bigint;
    EXCEPTION WHEN undefined_column THEN NULL;
    END;
    BEGIN
        ALTER TABLE cbos.order_items RENAME COLUMN price TO price_cents;
        ALTER TABLE cbos.order_items ALTER COLUMN price_cents TYPE BIGINT USING round(price_cents * 100)::bigint;
    EXCEPTION WHEN undefined_column THEN NULL;
    END;
    BEGIN
        ALTER TABLE cbos.order_items RENAME COLUMN total TO total_cents;
        ALTER TABLE cbos.order_items ALTER COLUMN total_cents TYPE BIGINT USING round(total_cents * 100)::bigint;
    EXCEPTION WHEN undefined_column THEN NULL;
    END;
    BEGIN
        ALTER TABLE cbos.agent_sales_records RENAME COLUMN amount TO amount_cents;
        ALTER TABLE cbos.agent_sales_records ALTER COLUMN amount_cents TYPE BIGINT USING round(amount_cents * 100)::bigint;
    EXCEPTION WHEN undefined_column THEN NULL;
    END;
    BEGIN
        ALTER TABLE cbos.agent_sales_records RENAME COLUMN commission TO commission_cents;
        ALTER TABLE cbos.agent_sales_records ALTER COLUMN commission_cents TYPE BIGINT USING round(commission_cents * 100)::bigint;
    EXCEPTION WHEN undefined_column THEN NULL;
    END;
    BEGIN
        ALTER TABLE cbos.scene_products RENAME COLUMN price TO price_cents;
        ALTER TABLE cbos.scene_products ALTER COLUMN price_cents TYPE BIGINT USING round(price_cents * 100)::bigint;
    EXCEPTION WHEN undefined_column THEN NULL;
    END;
END $$;

-- ============================================================================
-- 重放金额相关 RPC 最终态定义（按签名取最后定义，幂等 CREATE OR REPLACE）
-- ============================================================================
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
    END IF;
    IF v_status NOT IN (0, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品状态不合法');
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
            cover = v_cover, images = v_images, sort = v_sort, status = v_status, updated_at = NOW()
        WHERE p.id = v_id AND p.tenant_id = p_tenant_id;
        IF v_suggest IS DISTINCT FROM v_old.suggest_price_cents THEN
            INSERT INTO cbos.product_price_logs (tenant_id, spu_id, old_price_cents, new_price_cents, operator)
            VALUES (p_tenant_id, v_id, v_old.suggest_price_cents, v_suggest, NULLIF(p_operator, ''));
        END IF;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.products
            (tenant_id, category_id, brand_id, code, title, summary, details, suggest_price_cents,
             has_sku, cover, images, status, sort)
        VALUES (p_tenant_id, v_category_id, v_brand_id, v_code, v_title, v_summary, v_details,
                v_suggest, v_has_sku, v_cover, v_images, v_status, v_sort)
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
         has_sku, cover, images, status, sort)
    VALUES (p_tenant_id, v_src.category_id, v_src.brand_id, NULL, v_src.title || '（副本）',
            v_src.summary, v_src.details, v_src.suggest_price_cents, v_src.has_sku, v_src.cover,
            v_src.images, 0, v_src.sort)
    RETURNING id INTO v_new_id;
    INSERT INTO cbos.product_spu_attributes (tenant_id, spu_id, attribute_id, value)
    SELECT p_tenant_id, v_new_id, a.attribute_id, a.value
    FROM cbos.product_spu_attributes AS a
    WHERE a.tenant_id = p_tenant_id AND a.spu_id = p_spu_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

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
        WHERE l.tenant_id = p_tenant_id
          AND (p_spu_id IS NULL OR l.spu_id = p_spu_id)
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

CREATE OR REPLACE FUNCTION public.product_sku_template_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'specs', t.specs,
        'sort', t.sort,
        'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY t.sort, t.id), '[]'::jsonb)
    FROM cbos.product_sku_templates AS t
    WHERE t.tenant_id = p_tenant_id
$$;

CREATE OR REPLACE FUNCTION public.product_sku_template_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_name TEXT := btrim(COALESCE(p_payload->>'name', ''));
    v_specs JSONB := p_payload->'specs';
    v_sort INTEGER := COALESCE(NULLIF(p_payload->>'sort', '')::integer, 0);
    v_new_id BIGINT;
BEGIN
    IF v_name = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模板名称不能为空');
    END IF;
    IF v_specs IS NULL OR jsonb_typeof(v_specs) <> 'array' OR jsonb_array_length(v_specs) = 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '模板至少需要一条规格');
    END IF;
    IF v_id > 0 THEN
        PERFORM 1 FROM cbos.product_sku_templates AS t WHERE t.id = v_id AND t.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'SKU 模板不存在');
        END IF;
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.product_sku_templates AS t
        WHERE t.tenant_id = p_tenant_id AND t.name = v_name AND t.id <> v_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '模板名称已存在');
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.product_sku_templates AS t
        SET name = v_name, specs = v_specs, sort = v_sort, updated_at = NOW()
        WHERE t.id = v_id AND t.tenant_id = p_tenant_id;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.product_sku_templates (tenant_id, name, specs, sort)
        VALUES (p_tenant_id, v_name, v_specs, v_sort)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_sku_template_delete(p_tenant_id bigint, p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    DELETE FROM cbos.product_sku_templates AS t WHERE t.id = p_id AND t.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'SKU 模板不存在');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_spu_aftersale_get(p_tenant_id bigint, p_spu_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object('id', p.aftersale_template_id)
    FROM cbos.products AS p
    WHERE p.tenant_id = p_tenant_id AND p.id = p_spu_id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.product_sku_resolve_for_order(p_tenant_id bigint, p_sku_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', s.id,
        'spuId', p.id,
        'skuStatus', s.status,
        'spuStatus', p.status,
        'priceCents', s.price_cents,
        'specName', s.spec_name,
        'code', s.code,
        'title', p.title,
        'spuCode', p.code,
        'categoryId', p.category_id,
        'brandId', p.brand_id
    )
    FROM cbos.product_skus AS s
    JOIN cbos.products AS p ON p.id = s.spu_id AND p.tenant_id = s.tenant_id
    WHERE s.tenant_id = p_tenant_id AND s.id = p_sku_id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.scene_product_list(p_tenant_id bigint, p_scene_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', sp.id,
        'sceneId', sp.scene_id,
        'spuId', sp.spu_id,
        'spuTitle', p.title,
        'spuCode', p.code,
        'priceCents', sp.price_cents,
        'isRecommend', sp.is_recommend,
        'recommendSort', sp.recommend_sort,
        'stock', sp.stock,
        'soldCount', sp.sold_count,
        'createdAt', to_char(sp.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(sp.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY sp.recommend_sort, sp.id), '[]'::jsonb)
    FROM cbos.scene_products AS sp
    JOIN cbos.products AS p ON p.id = sp.spu_id AND p.tenant_id = sp.tenant_id
    WHERE sp.tenant_id = p_tenant_id
      AND (p_scene_id IS NULL OR sp.scene_id = p_scene_id)
$$;

CREATE OR REPLACE FUNCTION public.scene_product_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := COALESCE(NULLIF(p_payload->>'id', '')::bigint, 0);
    v_scene_id BIGINT := COALESCE(NULLIF(p_payload->>'sceneId', '')::bigint, 0);
    v_spu_id BIGINT := COALESCE(NULLIF(p_payload->>'spuId', '')::bigint, 0);
    v_price BIGINT := COALESCE(NULLIF(p_payload->>'priceCents', '')::bigint, 0);
    v_recommend BOOLEAN := COALESCE(NULLIF(p_payload->>'isRecommend', '')::boolean, FALSE);
    v_recommend_sort INTEGER := COALESCE(NULLIF(p_payload->>'recommendSort', '')::integer, 0);
    v_stock INTEGER := GREATEST(COALESCE(NULLIF(p_payload->>'stock', '')::integer, 0), 0);
    v_new_id BIGINT;
BEGIN
    IF v_scene_id <= 0 OR v_spu_id <= 0 OR v_price < 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '场景、商品或场景价不合法');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM cbos.products AS p WHERE p.id = v_spu_id AND p.tenant_id = p_tenant_id) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '商品不存在');
    END IF;
    IF v_id > 0 THEN
        PERFORM 1 FROM cbos.scene_products AS sp
        WHERE sp.id = v_id AND sp.tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '场景商品不存在');
        END IF;
    END IF;
    IF EXISTS (
        SELECT 1 FROM cbos.scene_products AS sp
        WHERE sp.tenant_id = p_tenant_id AND sp.scene_id = v_scene_id
          AND sp.spu_id = v_spu_id AND sp.id <> v_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '该场景下已配置此商品');
    END IF;
    IF v_id > 0 THEN
        UPDATE cbos.scene_products AS sp
        SET scene_id = v_scene_id, spu_id = v_spu_id, price_cents = v_price,
            is_recommend = v_recommend, recommend_sort = v_recommend_sort,
            stock = v_stock, updated_at = NOW()
        WHERE sp.id = v_id AND sp.tenant_id = p_tenant_id;
        v_new_id := v_id;
    ELSE
        INSERT INTO cbos.scene_products
            (tenant_id, scene_id, spu_id, price_cents, is_recommend, recommend_sort, stock)
        VALUES (p_tenant_id, v_scene_id, v_spu_id, v_price, v_recommend, v_recommend_sort, v_stock)
        RETURNING id INTO v_new_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_new_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.scene_product_delete(p_tenant_id bigint, p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
BEGIN
    DELETE FROM cbos.scene_products AS sp WHERE sp.id = p_id AND sp.tenant_id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '场景商品不存在');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.order_create(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order_no TEXT := NULLIF(btrim(COALESCE(p_payload->>'orderNo', '')), '');
    v_scene_id BIGINT := NULLIF(p_payload->>'sceneId', '')::bigint;
    v_agent_id BIGINT := NULLIF(p_payload->>'agentId', '')::bigint;
    v_sharer_id BIGINT := NULLIF(p_payload->>'sharerId', '')::bigint;
    v_receiver_name TEXT := btrim(COALESCE(p_payload->>'receiverName', ''));
    v_receiver_phone TEXT := btrim(COALESCE(p_payload->>'receiverPhone', ''));
    v_receiver_addr TEXT := btrim(COALESCE(p_payload->>'receiverAddr', ''));
    v_remark TEXT := NULLIF(btrim(COALESCE(p_payload->>'remark', '')), '');
    v_items JSONB := p_payload->'items';
    v_item JSONB;
    v_sku jsonb;
    v_deduct jsonb;
    v_spu_title TEXT;
    v_spu_code TEXT;
    v_category_id BIGINT;
    v_brand_id BIGINT;
    v_spu_status SMALLINT := 0;
    v_price BIGINT;
    v_scene_price BIGINT;
    v_quantity INTEGER;
    v_total BIGINT := 0;
    v_order_id BIGINT;
    v_existing_id BIGINT;
    v_existing_total BIGINT;
    v_rate NUMERIC(5, 4) := 0;
    v_scope_count INTEGER := 0;
    v_error_code TEXT := 'VALIDATION';
BEGIN
    IF v_order_no IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单号不能为空');
    END IF;
    IF v_receiver_name = '' OR v_receiver_phone = '' OR v_receiver_addr = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '收货信息不能为空');
    END IF;
    IF v_items IS NULL OR jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) = 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单至少需要一件商品');
    END IF;
    SELECT id, total_amount_cents INTO v_existing_id, v_existing_total
    FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.order_no = v_order_no LIMIT 1;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_existing_id, 'orderNo', v_order_no,
            'totalAmountCents', v_existing_total::text, 'isIdempotent', true
        ));
    END IF;

    SELECT COUNT(*)::integer INTO v_scope_count FROM cbos.agent_product_scopes AS s
    WHERE s.tenant_id = p_tenant_id AND s.agent_id = v_agent_id;
    IF v_agent_id IS NOT NULL THEN
        SELECT s.commission_rate INTO v_rate FROM cbos.agent_product_scopes AS s
        WHERE s.tenant_id = p_tenant_id AND s.agent_id = v_agent_id
          AND s.commission_rate > 0
        ORDER BY s.commission_rate DESC LIMIT 1;
    END IF;
    v_rate := COALESCE(v_rate, 0);

    INSERT INTO cbos.orders
        (tenant_id, order_no, scene_id, agent_id, sharer_id, receiver_name, receiver_phone, receiver_addr, remark)
    VALUES (p_tenant_id, v_order_no, v_scene_id, v_agent_id, v_sharer_id,
            v_receiver_name, v_receiver_phone, v_receiver_addr, v_remark)
    RETURNING id INTO v_order_id;

    FOR v_item IN SELECT value FROM jsonb_array_elements(v_items) LOOP
        v_quantity := COALESCE(NULLIF(v_item->>'quantity', '')::integer, 0);
        IF v_quantity IS NULL OR v_quantity <= 0 THEN
            v_error_code := 'VALIDATION';
            RAISE EXCEPTION '购买数量必须大于 0';
        END IF;
        v_sku := public.product_sku_resolve_for_order(
            p_tenant_id, NULLIF(v_item->>'skuId', '')::bigint
        );
        IF v_sku IS NULL THEN
            v_error_code := 'NOT_FOUND';
            RAISE EXCEPTION '部分商品或 SKU 不存在';
        END IF;
        v_spu_title := v_sku->>'title';
        v_spu_code := v_sku->>'spuCode';
        v_category_id := (v_sku->>'categoryId')::bigint;
        v_brand_id := (v_sku->>'brandId')::bigint;
        IF (v_sku->>'skuStatus')::integer <> 1 OR (v_sku->>'spuStatus')::integer <> 1 THEN
            v_error_code := 'NOT_FOUND';
            RAISE EXCEPTION '部分商品已下架';
        END IF;
        -- 价格重算：场景价优先
        v_price := (v_sku->>'priceCents')::bigint;
        IF v_scene_id IS NOT NULL THEN
            SELECT sp.price_cents INTO v_scene_price FROM cbos.scene_products AS sp
            WHERE sp.tenant_id = p_tenant_id AND sp.scene_id = v_scene_id AND sp.spu_id = (v_sku->>'spuId')::bigint LIMIT 1;
            IF FOUND THEN v_price := v_scene_price; END IF;
        END IF;
        -- 代理商商品范围校验：配置过范围时商品必须在范围内
        IF v_agent_id IS NOT NULL AND v_scope_count > 0 THEN
            IF NOT EXISTS (
                SELECT 1 FROM cbos.agent_product_scopes AS sc
                WHERE sc.tenant_id = p_tenant_id AND sc.agent_id = v_agent_id AND (
                    (sc.type = 1 AND sc.ref_id = v_category_id)
                    OR (sc.type = 2 AND sc.ref_id = v_brand_id)
                    OR (sc.type = 3 AND sc.ref_code = v_spu_code)
                )
            ) THEN
                v_error_code := 'VALIDATION';
                RAISE EXCEPTION '商品不在代理商销售范围内';
            END IF;
        END IF;
        v_deduct := public.product_stock_deduct(
            p_tenant_id, (v_sku->>'id')::bigint, v_quantity, v_order_no, '系统'
        );
        IF v_deduct->>'ok' <> 'true' THEN
            v_error_code := COALESCE(v_deduct->>'code', 'VALIDATION');
            RAISE EXCEPTION '%', COALESCE(v_deduct->>'message', '库存扣减失败');
        END IF;
        INSERT INTO cbos.order_items
            (tenant_id, order_id, spu_id, sku_id, spu_title, sku_name, price_cents, quantity, total_cents)
        VALUES (p_tenant_id, v_order_id, (v_sku->>'spuId')::bigint, (v_sku->>'id')::bigint,
                v_spu_title, v_sku->>'specName', v_price, v_quantity, v_price * v_quantity);
        v_total := v_total + v_price * v_quantity;
    END LOOP;

    UPDATE cbos.orders AS o SET total_amount_cents = v_total WHERE o.id = v_order_id AND o.tenant_id = p_tenant_id;
    IF v_agent_id IS NOT NULL THEN
        INSERT INTO cbos.agent_sales_records
            (tenant_id, agent_id, order_id, order_no, amount_cents, commission_rate, commission_cents)
        VALUES (p_tenant_id, v_agent_id, v_order_id, v_order_no, v_total, v_rate, round(v_total * v_rate)::bigint)
        ON CONFLICT (tenant_id, order_id, agent_id) DO NOTHING;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_order_id, 'orderNo', v_order_no, 'totalAmountCents', v_total::text, 'isIdempotent', false
    ));
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', v_error_code, 'message', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.order_list(p_tenant_id bigint, p_query jsonb)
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
    v_status INTEGER := NULLIF(p_query->>'status', '')::integer;
    v_agent_id BIGINT := NULLIF(p_query->>'agentId', '')::bigint;
    v_scene_id BIGINT := NULLIF(p_query->>'sceneId', '')::bigint;
    v_keyword TEXT := btrim(COALESCE(p_query->>'keyword', ''));
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT
            o.*,
            (SELECT COUNT(*)::integer FROM cbos.order_items AS i
             WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id) AS item_count
        FROM cbos.orders AS o
        WHERE o.tenant_id = p_tenant_id
          AND (v_status IS NULL OR o.status = v_status)
          AND (v_agent_id IS NULL OR o.agent_id = v_agent_id)
          AND (v_scene_id IS NULL OR o.scene_id = v_scene_id)
          AND (v_keyword = ''
               OR position(lower(v_keyword) IN lower(o.order_no)) > 0
               OR position(lower(v_keyword) IN lower(o.receiver_name)) > 0)
    ),
    paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', o.id,
                'orderNo', o.order_no,
                'sceneId', o.scene_id,
                'agentId', o.agent_id,
                'sharerId', o.sharer_id,
                'totalAmountCents', o.total_amount_cents,
                'paidAmountCents', o.paid_amount_cents,
                'status', o.status,
                'receiverName', o.receiver_name,
                'receiverPhone', o.receiver_phone,
                'receiverAddr', o.receiver_addr,
                'remark', o.remark,
                'itemCount', o.item_count,
                'paidAt', to_char(o.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'createdAt', to_char(o.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'updatedAt', to_char(o.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY o.created_at DESC, o.id DESC)
            FROM paged AS o
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.order_get(p_tenant_id bigint, p_order_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', o.id,
        'orderNo', o.order_no,
        'sceneId', o.scene_id,
        'agentId', o.agent_id,
        'sharerId', o.sharer_id,
        'totalAmountCents', o.total_amount_cents,
        'paidAmountCents', o.paid_amount_cents,
        'status', o.status,
        'receiverName', o.receiver_name,
        'receiverPhone', o.receiver_phone,
        'receiverAddr', o.receiver_addr,
        'remark', o.remark,
        'paidAt', to_char(o.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'shippedAt', to_char(o.shipped_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'finishedAt', to_char(o.finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'createdAt', to_char(o.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(o.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', i.id,
                'spuId', i.spu_id,
                'skuId', i.sku_id,
                'spuTitle', i.spu_title,
                'skuName', i.sku_name,
                'priceCents', i.price_cents,
                'quantity', i.quantity,
                'totalCents', i.total_cents
            ) ORDER BY i.id)
            FROM cbos.order_items AS i
            WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id
        ), '[]'::jsonb),
        'agentSale', (
            SELECT jsonb_build_object(
                'agentId', s.agent_id,
                'amountCents', s.amount_cents,
                'commissionRate', s.commission_rate::text,
                'commissionCents', s.commission_cents,
                'status', s.status
            )
            FROM cbos.agent_sales_records AS s
            WHERE s.tenant_id = o.tenant_id AND s.order_id = o.id LIMIT 1
        )
    )
    FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.id = p_order_id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.order_transition(
    p_tenant_id bigint,
    p_order_id bigint,
    p_status integer,
    p_remark text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order cbos.orders%ROWTYPE;
    v_rollback jsonb;
    v_error_code TEXT := 'VALIDATION';
BEGIN
    IF p_status IS NULL OR p_status NOT BETWEEN 1 AND 7 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单状态不合法');
    END IF;
    SELECT * INTO v_order FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '订单不存在');
    END IF;
    IF NOT (
        (v_order.status = 1 AND p_status IN (2, 7))
        OR (v_order.status = 2 AND p_status IN (3, 5, 6))
        OR (v_order.status = 3 AND p_status IN (4, 5, 6))
        OR (v_order.status = 4 AND p_status IN (5, 6))
        OR (v_order.status = 5 AND p_status IN (4, 6))
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '不允许的订单状态流转');
    END IF;
    IF p_status IN (6, 7) THEN
        v_rollback := public.product_stock_rollback(p_tenant_id, v_order.order_no);
        IF v_rollback->>'ok' <> 'true' THEN
            v_error_code := COALESCE(v_rollback->>'code', 'VALIDATION');
            RAISE EXCEPTION '%', COALESCE(v_rollback->>'message', '库存回滚失败');
        END IF;
        UPDATE cbos.agent_sales_records AS s
        SET status = 2, settled_at = NOW()
        WHERE s.tenant_id = p_tenant_id AND s.order_id = p_order_id AND s.status = 0;
    END IF;
    IF p_status = 4 THEN
        UPDATE cbos.scene_products AS sp
        SET sold_count = sp.sold_count + summed.quantity, updated_at = NOW()
        FROM (
            SELECT i.spu_id, SUM(i.quantity)::integer AS quantity
            FROM cbos.order_items AS i
            WHERE i.tenant_id = p_tenant_id AND i.order_id = p_order_id
            GROUP BY i.spu_id
        ) AS summed
        WHERE sp.tenant_id = p_tenant_id AND sp.scene_id = v_order.scene_id AND sp.spu_id = summed.spu_id;
    END IF;
    UPDATE cbos.orders AS o
    SET status = p_status,
        remark = COALESCE(NULLIF(btrim(COALESCE(p_remark, '')), ''), o.remark),
        paid_at = CASE WHEN p_status = 2 THEN NOW() ELSE o.paid_at END,
        paid_amount_cents = CASE WHEN p_status = 2 THEN o.total_amount_cents ELSE o.paid_amount_cents END,
        shipped_at = CASE WHEN p_status = 3 THEN NOW() ELSE o.shipped_at END,
        finished_at = CASE WHEN p_status = 4 THEN NOW() ELSE o.finished_at END,
        updated_at = NOW()
    WHERE o.id = p_order_id AND o.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_order_id, 'status', p_status));
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', v_error_code, 'message', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.payment_unified_order(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order_id BIGINT := NULLIF(p_payload->>'orderId', '')::bigint;
    v_channel TEXT := COALESCE(NULLIF(p_payload->>'channel', ''), 'WECHAT');
    v_order jsonb;
    v_order_no TEXT;
    v_amount_cents BIGINT;
    v_access_mode TEXT := 'MP_MERCHANT';
    v_existing cbos.payment%ROWTYPE;
    v_payment_id BIGINT;
BEGIN
    IF v_order_id IS NULL OR v_channel NOT IN ('WECHAT', 'ALIPAY') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单 ID 或支付渠道不合法');
    END IF;
    v_order := public.order_get(p_tenant_id, v_order_id);
    IF v_order IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '订单不存在');
    END IF;
    IF (v_order->>'status')::integer <> 1 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '订单状态不允许支付');
    END IF;
    v_order_no := v_order->>'orderNo';
    v_amount_cents := (v_order->>'totalAmountCents')::bigint;
    SELECT access_mode INTO v_access_mode FROM cbos.tenant_payment_config
    WHERE tenant_id = p_tenant_id LIMIT 1;
    v_access_mode := COALESCE(v_access_mode, 'MP_MERCHANT');

    SELECT * INTO v_existing FROM cbos.payment AS p
    WHERE p.tenant_id = p_tenant_id AND p.order_no = v_order_no
      AND p.status IN ('PENDING', 'PAYING', 'PAID')
    ORDER BY p.id DESC LIMIT 1;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'paymentId', v_existing.id, 'outTradeNo', v_existing.out_trade_no,
            'amountCents', v_existing.amount_cents, 'channel', v_existing.channel,
            'accessMode', v_existing.access_mode, 'isExisting', true
        ));
    END IF;

    INSERT INTO cbos.payment
        (tenant_id, order_id, order_no, channel, access_mode, out_trade_no, amount_cents, status)
    VALUES (p_tenant_id, v_order_id, v_order_no, v_channel, v_access_mode, v_order_no, v_amount_cents, 'PENDING')
    ON CONFLICT (tenant_id, out_trade_no) DO NOTHING
    RETURNING id INTO v_payment_id;
    IF v_payment_id IS NULL THEN
        SELECT * INTO v_existing FROM cbos.payment AS p
        WHERE p.tenant_id = p_tenant_id AND p.out_trade_no = v_order_no LIMIT 1;
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'paymentId', v_existing.id, 'outTradeNo', v_existing.out_trade_no,
            'amountCents', v_existing.amount_cents, 'channel', v_existing.channel,
            'accessMode', v_existing.access_mode, 'isExisting', true
        ));
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'paymentId', v_payment_id, 'outTradeNo', v_order_no,
        'amountCents', v_amount_cents, 'channel', v_channel,
        'accessMode', v_access_mode, 'isExisting', false
    ));
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.payment_callback_apply(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_out_trade_no TEXT := NULLIF(btrim(COALESCE(p_payload->>'outTradeNo', '')), '');
    v_transaction_id TEXT := NULLIF(btrim(COALESCE(p_payload->>'transactionId', '')), '');
    v_event_id TEXT := NULLIF(btrim(COALESCE(p_payload->>'eventId', '')), '');
    v_amount_cents BIGINT := NULLIF(p_payload->>'amountCents', '')::bigint;
    v_raw_hash TEXT := COALESCE(p_payload->>'rawHash', '');
    v_payment cbos.payment%ROWTYPE;
    v_inserted BOOLEAN := FALSE;
    v_transition jsonb;
    v_error_code TEXT := 'VALIDATION';
BEGIN
    IF v_out_trade_no IS NULL OR v_event_id IS NULL OR v_amount_cents IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '回调必要字段缺失');
    END IF;
    INSERT INTO cbos.callback_event
        (tenant_id, provider, event_id, out_trade_no, event_type, raw_hash)
    VALUES (p_tenant_id, 'WECHAT', v_event_id, v_out_trade_no, 'PAY_SUCCESS', v_raw_hash)
    ON CONFLICT (tenant_id, provider, event_id, out_trade_no) DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    IF NOT v_inserted THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', true, 'status', 'DUPLICATE'));
    END IF;

    SELECT * INTO v_payment FROM cbos.payment AS p
    WHERE p.tenant_id = p_tenant_id AND p.out_trade_no = v_out_trade_no FOR UPDATE;
    IF NOT FOUND THEN
        v_error_code := 'NOT_FOUND';
        RAISE EXCEPTION '支付单不存在';
    END IF;
    IF v_payment.status IN ('PAID', 'REFUNDED', 'CLOSED') THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', true, 'status', v_payment.status));
    END IF;
    IF abs(v_amount_cents - v_payment.amount_cents) > 1 THEN
        INSERT INTO cbos.reconciliation_log
            (tenant_id, date, channel, order_no, gateway_amount_cents, local_amount_cents, diff_type)
        VALUES (p_tenant_id, to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD'), v_payment.channel,
                v_payment.order_no, v_amount_cents, v_payment.amount_cents, 'AMOUNT_MISMATCH');
        UPDATE cbos.payment SET status = 'MANUAL_REVIEW', updated_at = NOW()
        WHERE id = v_payment.id AND tenant_id = p_tenant_id;
        v_error_code := 'AMOUNT_MISMATCH';
        RAISE EXCEPTION '回调金额与重算金额不一致';
    END IF;

    UPDATE cbos.payment AS p
    SET status = 'PAID',
        transaction_id = COALESCE(v_transaction_id, p.transaction_id),
        raw_callback_hash = v_raw_hash,
        paid_at = NOW(), updated_at = NOW()
    WHERE p.id = v_payment.id AND p.tenant_id = p_tenant_id
      AND p.status IN ('PENDING', 'PAYING');
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', true, 'status', 'PAID'));
    END IF;

    v_transition := public.order_transition(p_tenant_id, v_payment.order_id, 2, NULL);
    IF v_transition->>'ok' <> 'true' THEN
        v_error_code := COALESCE(v_transition->>'code', 'VALIDATION');
        RAISE EXCEPTION '%', COALESCE(v_transition->>'message', '订单状态推进失败');
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', false, 'status', 'PAID'));
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', v_error_code, 'message', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.payment_refund_apply(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payment_id BIGINT := NULLIF(p_payload->>'paymentId', '')::bigint;
    v_amount_cents BIGINT := NULLIF(p_payload->>'amountCents', '')::bigint;
    v_reason TEXT := btrim(COALESCE(p_payload->>'reason', ''));
    v_apply_by TEXT := NULLIF(btrim(COALESCE(p_payload->>'applyBy', '')), '');
    v_payment cbos.payment%ROWTYPE;
    v_refunded BIGINT := 0;
    v_monthly_count INTEGER := 0;
    v_refund_no TEXT;
    v_refund_id BIGINT;
    v_max_monthly INTEGER := 10;
BEGIN
    IF v_payment_id IS NULL OR v_amount_cents IS NULL OR v_amount_cents <= 0 OR v_reason = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '退款金额或原因不合法');
    END IF;
    SELECT * INTO v_payment FROM cbos.payment AS p
    WHERE p.id = v_payment_id AND p.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '支付单不存在');
    END IF;
    IF v_payment.status <> 'PAID' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '仅已支付订单可申请退款');
    END IF;
    SELECT COALESCE(SUM(r.amount_cents), 0)::bigint INTO v_refunded
    FROM cbos.refund AS r
    WHERE r.tenant_id = p_tenant_id AND r.payment_id = v_payment_id AND r.status <> 'FAILED';
    IF v_refunded + v_amount_cents > v_payment.amount_cents THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '累计退款金额不能超过实付金额');
    END IF;
    SELECT COUNT(*)::integer INTO v_monthly_count FROM cbos.refund AS r
    WHERE r.tenant_id = p_tenant_id AND r.payment_id = v_payment_id
      AND r.created_at >= date_trunc('month', NOW());
    IF v_monthly_count >= v_max_monthly THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '本月退款次数已达上限');
    END IF;

    v_refund_no := 'R' || to_char(NOW() AT TIME ZONE 'UTC', 'YYYYMMDD')
        || '_' || substr(md5(random()::text || p_payload::text), 1, 10);
    INSERT INTO cbos.refund
        (tenant_id, order_id, payment_id, refund_no, amount_cents, reason, status, apply_by)
    VALUES (p_tenant_id, v_payment.order_id, v_payment.id, v_refund_no, v_amount_cents, v_reason, 'APPLY', v_apply_by)
    RETURNING id INTO v_refund_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_refund_id, 'refundNo', v_refund_no));
END;
$$;

CREATE OR REPLACE FUNCTION public.payment_refund_audit(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_approved BOOLEAN := COALESCE(NULLIF(p_payload->>'approved', '')::boolean, FALSE);
    v_audit_by TEXT := NULLIF(btrim(COALESCE(p_payload->>'auditBy', '')), '');
    v_refund cbos.refund%ROWTYPE;
    v_out_trade_no TEXT;
    v_payment_cents BIGINT;
BEGIN
    IF v_id IS NULL OR v_audit_by IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '审批参数不完整');
    END IF;
    SELECT * INTO v_refund FROM cbos.refund AS r
    WHERE r.id = v_id AND r.tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '退款单不存在');
    END IF;
    IF v_refund.status <> 'APPLY' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '退款单当前状态不允许审批');
    END IF;
    IF v_refund.apply_by = v_audit_by THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '申请人与审批人不得为同一账号');
    END IF;
    UPDATE cbos.refund AS r
    SET status = CASE WHEN v_approved THEN 'AUDITED' ELSE 'FAILED' END,
        audit_by = v_audit_by, audited_at = NOW(), updated_at = NOW()
    WHERE r.id = v_id AND r.tenant_id = p_tenant_id;
    SELECT p.out_trade_no, p.amount_cents INTO v_out_trade_no, v_payment_cents
    FROM cbos.payment AS p WHERE p.id = v_refund.payment_id AND p.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'status', CASE WHEN v_approved THEN 'AUDITED' ELSE 'FAILED' END,
        'refundNo', v_refund.refund_no, 'outTradeNo', v_out_trade_no,
        'amountCents', v_refund.amount_cents, 'totalAmountCents', v_payment_cents
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.payment_refund_callback_apply(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_refund_no TEXT := NULLIF(btrim(COALESCE(p_payload->>'refundNo', '')), '');
    v_event_id TEXT := NULLIF(btrim(COALESCE(p_payload->>'eventId', '')), '');
    v_raw_hash TEXT := COALESCE(p_payload->>'rawHash', '');
    v_refund cbos.refund%ROWTYPE;
    v_payment cbos.payment%ROWTYPE;
    v_refunded BIGINT := 0;
    v_inserted BOOLEAN := FALSE;
    v_transition jsonb;
    v_error_code TEXT := 'VALIDATION';
BEGIN
    IF v_refund_no IS NULL OR v_event_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '退款回调字段缺失');
    END IF;
    INSERT INTO cbos.callback_event
        (tenant_id, provider, event_id, out_trade_no, event_type, raw_hash)
    VALUES (p_tenant_id, 'WECHAT', v_event_id, v_refund_no, 'REFUND_SUCCESS', v_raw_hash)
    ON CONFLICT (tenant_id, provider, event_id, out_trade_no) DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    IF NOT v_inserted THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', true));
    END IF;
    SELECT * INTO v_refund FROM cbos.refund AS r
    WHERE r.tenant_id = p_tenant_id AND r.refund_no = v_refund_no FOR UPDATE;
    IF NOT FOUND THEN
        v_error_code := 'NOT_FOUND';
        RAISE EXCEPTION '退款单不存在';
    END IF;
    IF v_refund.status = 'SUCCESS' THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', true));
    END IF;
    IF v_refund.status <> 'AUDITED' THEN
        v_error_code := 'VALIDATION';
        RAISE EXCEPTION '退款单未经审批，不允许回调入账';
    END IF;
    UPDATE cbos.refund SET status = 'SUCCESS', refunded_at = NOW(), updated_at = NOW()
    WHERE id = v_refund.id AND tenant_id = p_tenant_id;
    SELECT * INTO v_payment FROM cbos.payment AS p
    WHERE p.id = v_refund.payment_id AND p.tenant_id = p_tenant_id FOR UPDATE;
    IF FOUND THEN
        SELECT COALESCE(SUM(r.amount_cents), 0)::bigint INTO v_refunded
        FROM cbos.refund AS r
        WHERE r.tenant_id = p_tenant_id AND r.payment_id = v_payment.id AND r.status = 'SUCCESS';
        IF v_refunded >= v_payment.amount_cents THEN
            UPDATE cbos.payment SET status = 'REFUNDED', updated_at = NOW() WHERE id = v_payment.id;
            v_transition := public.order_transition(p_tenant_id, v_payment.order_id, 6, '全额退款成功');
            IF v_transition->>'ok' <> 'true' THEN
                v_error_code := COALESCE(v_transition->>'code', 'VALIDATION');
                RAISE EXCEPTION '%', COALESCE(v_transition->>'message', '订单退款状态推进失败');
            END IF;
        END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('isIdempotent', false, 'status', 'SUCCESS'));
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', v_error_code, 'message', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.payment_timeout_close(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_row RECORD;
    v_transition jsonb;
    v_closed INTEGER := 0;
BEGIN
    FOR v_row IN
        SELECT p.id, p.order_id FROM cbos.payment AS p
        WHERE p.tenant_id = p_tenant_id AND p.status = 'PENDING'
          AND p.created_at <= NOW() - INTERVAL '30 minutes'
        ORDER BY p.created_at LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500)
    LOOP
        v_transition := public.order_transition(p_tenant_id, v_row.order_id, 7, '支付超时关单');
        IF v_transition->>'ok' = 'true' THEN
            UPDATE cbos.payment AS p SET status = 'CLOSED', updated_at = NOW()
            WHERE p.id = v_row.id AND p.tenant_id = p_tenant_id;
            v_closed := v_closed + 1;
        END IF;
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('closed', v_closed));
END;
$$;

CREATE OR REPLACE FUNCTION public.payment_list(p_tenant_id bigint, p_query jsonb)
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
    v_status TEXT := NULLIF(p_query->>'status', '');
    v_channel TEXT := NULLIF(p_query->>'channel', '');
    v_keyword TEXT := btrim(COALESCE(p_query->>'keyword', ''));
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT p.* FROM cbos.payment AS p
        WHERE p.tenant_id = p_tenant_id
          AND (v_status IS NULL OR p.status = v_status)
          AND (v_channel IS NULL OR p.channel = v_channel)
          AND (v_keyword = '' OR position(lower(v_keyword) IN lower(p.out_trade_no)) > 0
               OR position(lower(v_keyword) IN lower(p.order_no)) > 0)
    ),
    paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', p.id, 'orderId', p.order_id, 'orderNo', p.order_no,
                'channel', p.channel, 'accessMode', p.access_mode,
                'outTradeNo', p.out_trade_no, 'transactionId', p.transaction_id,
                'amountCents', p.amount_cents, 'status', p.status,
                'rawCallbackHash', p.raw_callback_hash,
                'paidAt', to_char(p.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'updatedAt', to_char(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY p.created_at DESC, p.id DESC)
            FROM paged AS p
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.payment_get(p_tenant_id bigint, p_payment_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', p.id, 'orderId', p.order_id, 'orderNo', p.order_no,
        'channel', p.channel, 'accessMode', p.access_mode,
        'outTradeNo', p.out_trade_no, 'transactionId', p.transaction_id,
        'amountCents', p.amount_cents, 'status', p.status,
        'rawCallbackHash', p.raw_callback_hash,
        'paidAt', to_char(p.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(p.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )
    FROM cbos.payment AS p WHERE p.tenant_id = p_tenant_id AND p.id = p_payment_id LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.refund_list(p_tenant_id bigint, p_query jsonb)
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
    v_status TEXT := NULLIF(p_query->>'status', '');
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT r.* FROM cbos.refund AS r
        WHERE r.tenant_id = p_tenant_id AND (v_status IS NULL OR r.status = v_status)
    ),
    paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', r.id, 'orderId', r.order_id, 'paymentId', r.payment_id,
                'refundNo', r.refund_no, 'amountCents', r.amount_cents,
                'reason', r.reason, 'status', r.status,
                'applyBy', r.apply_by, 'auditBy', r.audit_by,
                'createdAt', to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'refundedAt', to_char(r.refunded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY r.created_at DESC, r.id DESC)
            FROM paged AS r
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.reconciliation_list(p_tenant_id bigint, p_query jsonb)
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
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT l.* FROM cbos.reconciliation_log AS l WHERE l.tenant_id = p_tenant_id
    ),
    paged AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', l.id, 'date', l.date, 'channel', l.channel,
                'orderNo', l.order_no, 'gatewayAmountCents', l.gateway_amount_cents,
                'localAmountCents', l.local_amount_cents, 'diffType', l.diff_type,
                'status', l.status,
                'createdAt', to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY l.created_at DESC, l.id DESC)
            FROM paged AS l
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.payment_config_get(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'tenantId', c.tenant_id, 'accessMode', c.access_mode,
        'mchIdMasked', c.mch_id_masked, 'bankCardLast4', c.bank_card_last4,
        'bankName', c.bank_name, 'settlementStatus', c.settlement_status,
        'authorizedAt', to_char(c.authorized_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedBy', c.updated_by,
        'updatedAt', to_char(c.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )
    FROM cbos.tenant_payment_config AS c WHERE c.tenant_id = p_tenant_id LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.payment_config_update(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_mode TEXT := COALESCE(NULLIF(p_payload->>'accessMode', ''), '');
    v_last4 TEXT := NULLIF(btrim(COALESCE(p_payload->>'bankCardLast4', '')), '');
    v_bank TEXT := NULLIF(btrim(COALESCE(p_payload->>'bankName', '')), '');
    v_status TEXT := COALESCE(NULLIF(p_payload->>'settlementStatus', ''), 'PENDING_VERIFY');
    v_updated_by TEXT := NULLIF(btrim(COALESCE(p_payload->>'updatedBy', '')), '');
BEGIN
    IF v_mode NOT IN ('MP_MERCHANT', 'TENANT_MP_AUTH', 'OWN_MCH') OR COALESCE((p_payload->>'isConfirmed')::boolean, FALSE) <> TRUE THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '接入方式不合法或未二次确认');
    END IF;
    IF v_last4 IS NOT NULL AND v_last4 !~ '^\d{4}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '仅允许保存银行卡后四位');
    END IF;
    IF v_status NOT IN ('PENDING_VERIFY', 'ACTIVE', 'UNBOUND') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '结算状态不合法');
    END IF;
    INSERT INTO cbos.tenant_payment_config
        (tenant_id, access_mode, bank_card_last4, bank_name, settlement_status, authorized_at, updated_by)
    VALUES (p_tenant_id, v_mode, v_last4, v_bank, v_status,
            CASE WHEN v_status = 'ACTIVE' THEN NOW() ELSE NULL END, v_updated_by)
    ON CONFLICT (tenant_id) DO UPDATE SET
        access_mode = EXCLUDED.access_mode,
        bank_card_last4 = COALESCE(EXCLUDED.bank_card_last4, cbos.tenant_payment_config.bank_card_last4),
        bank_name = COALESCE(EXCLUDED.bank_name, cbos.tenant_payment_config.bank_name),
        settlement_status = EXCLUDED.settlement_status,
        authorized_at = CASE WHEN EXCLUDED.settlement_status = 'ACTIVE' THEN NOW() ELSE cbos.tenant_payment_config.authorized_at END,
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW();
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('tenantId', p_tenant_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.product_public_categories(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', c.id, 'parentId', c.parent_id, 'name', c.name,
        'image', c.image, 'sort', c.sort
    ) ORDER BY c.sort, c.id), '[]'::jsonb)
    FROM cbos.product_categories AS c
    WHERE c.tenant_id = p_tenant_id AND c.status = 1
$$;

CREATE OR REPLACE FUNCTION public.product_public_brands(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', b.id, 'name', b.name, 'image', b.image, 'description', b.description
    ) ORDER BY b.sort, b.id), '[]'::jsonb)
    FROM cbos.product_brands AS b
    WHERE b.tenant_id = p_tenant_id AND b.status = 1
$$;

CREATE OR REPLACE FUNCTION public.product_public_products_list(p_tenant_id bigint, p_query jsonb)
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
    v_category_id BIGINT := NULLIF(p_query->>'categoryId', '')::bigint;
    v_brand_id BIGINT := NULLIF(p_query->>'brandId', '')::bigint;
    v_keyword TEXT := btrim(COALESCE(p_query->>'keyword', ''));
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT p.*, c.name AS category_name, b.name AS brand_name,
               COALESCE((SELECT SUM(s.stock)::integer FROM cbos.product_skus AS s
                         WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1), 0) AS stock_total,
               (SELECT COUNT(*)::integer FROM cbos.product_skus AS s
                WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1) AS sku_count
        FROM cbos.products AS p
        LEFT JOIN cbos.product_categories AS c ON c.id = p.category_id AND c.tenant_id = p.tenant_id AND c.status = 1
        LEFT JOIN cbos.product_brands AS b ON b.id = p.brand_id AND b.tenant_id = p.tenant_id AND b.status = 1
        WHERE p.tenant_id = p_tenant_id AND p.status = 1
          AND (v_category_id IS NULL OR p.category_id = v_category_id)
          AND (v_brand_id IS NULL OR p.brand_id = v_brand_id)
          AND (v_keyword = '' OR position(lower(v_keyword) IN lower(p.title)) > 0)
    ),
    paged AS (
        SELECT * FROM filtered ORDER BY sort ASC, id DESC LIMIT v_page_size OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', p.id, 'title', p.title, 'code', p.code,
                'categoryId', p.category_id, 'categoryName', p.category_name,
                'brandId', p.brand_id, 'brandName', p.brand_name,
                'summary', p.summary, 'suggestPriceCents', p.suggest_price_cents,
                'hasSku', p.has_sku, 'cover', p.cover, 'images', COALESCE(p.images, '[]'::jsonb),
                'sort', p.sort, 'stock', p.stock_total, 'skuCount', p.sku_count,
                'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY p.sort, p.id DESC)
            FROM paged AS p
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page, 'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.product_public_attributes(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', a.id, 'groupId', a.group_id, 'groupName', g.name,
        'name', a.name, 'inputType', a.input_type, 'isRequired', a.is_required,
        'presetValues', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('id', v.id, 'value', v.value) ORDER BY v.sort, v.id)
            FROM cbos.product_attribute_values AS v
            WHERE v.tenant_id = a.tenant_id AND v.attribute_id = a.id AND v.status = 1
        ), '[]'::jsonb)
    ) ORDER BY g.sort, a.sort, a.id), '[]'::jsonb)
    FROM cbos.product_attributes AS a
    JOIN cbos.product_attribute_groups AS g ON g.id = a.group_id AND g.tenant_id = a.tenant_id AND g.status = 1
    WHERE a.tenant_id = p_tenant_id AND a.status = 1
$$;

CREATE OR REPLACE FUNCTION public.scene_public_products(p_tenant_id bigint, p_scene_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'spuId', p.id, 'spuTitle', p.title, 'spuCode', p.code,
        'priceCents', sp.price_cents, 'suggestPriceCents', p.suggest_price_cents,
        'cover', p.cover, 'isRecommend', sp.is_recommend,
        'recommendSort', sp.recommend_sort, 'stock', sp.stock, 'soldCount', sp.sold_count
    ) ORDER BY sp.is_recommend DESC, sp.recommend_sort, sp.id), '[]'::jsonb)
    FROM cbos.scene_products AS sp
    JOIN cbos.products AS p ON p.id = sp.spu_id AND p.tenant_id = sp.tenant_id AND p.status = 1
    WHERE sp.tenant_id = p_tenant_id AND sp.scene_id = p_scene_id
$$;

CREATE OR REPLACE FUNCTION public.scene_public_resolve(p_tenant_id bigint, p_scene_id bigint, p_spu_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'spuId', p.id, 'sceneId', sp.scene_id,
        'priceCents', sp.price_cents, 'stock', sp.stock, 'soldCount', sp.sold_count
    )
    FROM cbos.scene_products AS sp
    JOIN cbos.products AS p ON p.id = sp.spu_id AND p.tenant_id = sp.tenant_id AND p.status = 1
    WHERE sp.tenant_id = p_tenant_id AND sp.scene_id = p_scene_id AND sp.spu_id = p_spu_id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.order_public_status(p_tenant_id bigint, p_order_no text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'orderNo', o.order_no,
        'status', o.status,
        'statusLabel', CASE o.status
            WHEN 1 THEN '待付款' WHEN 2 THEN '待发货' WHEN 3 THEN '已发货'
            WHEN 4 THEN '已完成' WHEN 5 THEN '退款中' WHEN 6 THEN '已退款' ELSE '已取消'
        END,
        'totalAmountCents', o.total_amount_cents,
        'paidAmountCents', o.paid_amount_cents,
        'createdAt', to_char(o.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'paidAt', to_char(o.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'shippedAt', to_char(o.shipped_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'finishedAt', to_char(o.finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'spuTitle', i.spu_title, 'skuName', i.sku_name,
                'priceCents', i.price_cents, 'quantity', i.quantity, 'totalCents', i.total_cents
            ) ORDER BY i.id)
            FROM cbos.order_items AS i
            WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id
        ), '[]'::jsonb)
    )
    FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.order_no = p_order_no
    LIMIT 1
$$;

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
                'publicId', p.public_id,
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

CREATE OR REPLACE FUNCTION public.product_get(p_tenant_id bigint, p_public_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', p.id,
        'publicId', p.public_id,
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
    WHERE p.tenant_id = p_tenant_id AND p.public_id = p_public_id
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.product_save_full(
    p_tenant_id bigint,
    p_operator text,
    p_payload jsonb,
    p_skus jsonb,
    p_attributes jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_spu jsonb;
    v_sku jsonb;
    v_attr jsonb;
    v_spu_id BIGINT;
    v_aftersale_id BIGINT;
    v_error_code TEXT := 'VALIDATION';
BEGIN
    v_spu := public.product_upsert(p_tenant_id, p_operator, p_payload);
    IF v_spu->>'ok' <> 'true' THEN
        v_error_code := COALESCE(v_spu->>'code', 'VALIDATION');
        RAISE EXCEPTION '%', COALESCE(v_spu->>'message', '商品保存失败');
    END IF;
    v_spu_id := (v_spu->'data'->>'id')::bigint;
    IF p_payload ? 'aftersaleTemplateId' THEN
        v_aftersale_id := NULLIF(p_payload->>'aftersaleTemplateId', '')::bigint;
        IF v_aftersale_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM cbos.posts AS t
            WHERE t.id = v_aftersale_id AND t.tenant_id = p_tenant_id AND t.post_type = 'aftersale_template'
        ) THEN
            RAISE EXCEPTION '售后模板不存在';
        END IF;
        UPDATE cbos.products AS p
        SET aftersale_template_id = v_aftersale_id, updated_at = NOW()
        WHERE p.id = v_spu_id AND p.tenant_id = p_tenant_id;
    END IF;
    IF p_skus IS NOT NULL THEN
        v_sku := public.product_sku_batch_replace(p_tenant_id, v_spu_id, p_operator, p_skus);
        IF v_sku->>'ok' <> 'true' THEN
            v_error_code := COALESCE(v_sku->>'code', 'VALIDATION');
            RAISE EXCEPTION '%', COALESCE(v_sku->>'message', 'SKU 保存失败');
        END IF;
    END IF;
    IF p_attributes IS NOT NULL THEN
        v_attr := public.product_spu_attribute_set(p_tenant_id, v_spu_id, p_attributes);
        IF v_attr->>'ok' <> 'true' THEN
            v_error_code := COALESCE(v_attr->>'code', 'VALIDATION');
            RAISE EXCEPTION '%', COALESCE(v_attr->>'message', '属性值保存失败');
        END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_spu_id));
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', v_error_code, 'message', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.product_public_product_get(p_tenant_id bigint, p_spu_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', p.id, 'title', p.title, 'code', p.code,
        'categoryId', p.category_id, 'categoryName', c.name,
        'brandId', p.brand_id, 'brandName', b.name,
        'summary', p.summary, 'details', p.details, 'suggestPriceCents', p.suggest_price_cents,
        'hasSku', p.has_sku, 'cover', p.cover, 'images', COALESCE(p.images, '[]'::jsonb),
        'sort', p.sort,
        'stock', COALESCE((SELECT SUM(s.stock)::integer FROM cbos.product_skus AS s
                          WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1), 0),
        'skuCount', (SELECT COUNT(*)::integer FROM cbos.product_skus AS s
                     WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1),
        'createdAt', to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'skus', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', s.id, 'specName', s.spec_name, 'specValue', s.spec_value::text,
                'priceCents', s.price_cents, 'stock', s.stock, 'code', s.code, 'image', s.image
            ) ORDER BY s.id)
            FROM cbos.product_skus AS s
            WHERE s.tenant_id = p.tenant_id AND s.spu_id = p.id AND s.status = 1
        ), '[]'::jsonb),
        'attributes', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('attributeId', a.attribute_id, 'value', a.value) ORDER BY a.id)
            FROM cbos.product_spu_attributes AS a
            WHERE a.tenant_id = p.tenant_id AND a.spu_id = p.id
        ), '[]'::jsonb),
        'aftersaleTemplate', (
            SELECT jsonb_build_object('title', t.title, 'content', t.content)
            FROM cbos.posts AS t
            WHERE t.id = p.aftersale_template_id AND t.tenant_id = p_tenant_id AND t.post_type = 'aftersale_template' AND t.status = 'published' LIMIT 1
        )
    )
    FROM cbos.products AS p
    LEFT JOIN cbos.product_categories AS c ON c.id = p.category_id AND c.tenant_id = p.tenant_id AND c.status = 1
    LEFT JOIN cbos.product_brands AS b ON b.id = p.brand_id AND b.tenant_id = p.tenant_id AND b.status = 1
    WHERE p.tenant_id = p_tenant_id AND p.id = p_spu_id AND p.status = 1
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.product_aftersale_template_list(
    p_tenant_id bigint,
    p_keyword text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', t.id,
        'publicId', t.public_id,
        'title', t.title,
        'content', t.content,
        'sort', 0,
        'status', CASE WHEN t.status = 'published' THEN 1 ELSE 0 END,
        'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) ORDER BY t.id), '[]'::jsonb)
    FROM cbos.posts AS t
    WHERE t.tenant_id = p_tenant_id
      AND t.post_type = 'aftersale_template'
      AND (COALESCE(p_keyword, '') = '' OR position(lower(p_keyword) IN lower(t.title)) > 0)
$$;

-- ============================================================================
-- 移除已被 0047 迁移放弃的售后模板 upsert/delete 旧函数（原引用已删除的旧表）
-- ============================================================================
DROP FUNCTION IF EXISTS public.product_aftersale_template_upsert(bigint, jsonb);
DROP FUNCTION IF EXISTS public.product_aftersale_template_delete(bigint, bigint);
