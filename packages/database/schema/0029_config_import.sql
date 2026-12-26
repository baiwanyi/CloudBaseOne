-- ============================================================================
-- 0029_config_import：批量导入配置（单事务全量校验后写入并记录历史）
-- 复用约定：云函数先对明文做类型校验与加密，再经 RdbService.rpc 提交；本函数只做结构校验与原子写入。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；系统项 is_system 不由导入修改。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行；同名配置覆盖更新，值未变化不递增版本、不写历史。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.config_import(p_tenant_id bigint, p_items jsonb, p_operator text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_normalized jsonb := '[]'::jsonb;
    v_raw jsonb;
    v_item jsonb;
    v_index integer := 0;
    v_key text;
    v_type text;
    v_group text;
    v_value text;
    v_desc text;
    v_default text;
    v_candidates jsonb;
    v_status smallint;
    v_encrypt boolean;
    v_seen text[] := ARRAY[]::text[];
    v_old cbos.system_config%ROWTYPE;
    v_new cbos.system_config%ROWTYPE;
    v_new_value text;
    v_created integer := 0;
    v_updated integer := 0;
    v_unchanged integer := 0;
    v_operator text := LEFT(NULLIF(btrim(COALESCE(p_operator, '')), ''), 128);
BEGIN
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '导入数据须为数组');
    END IF;
    IF jsonb_array_length(p_items) < 1 OR jsonb_array_length(p_items) > 100 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '导入配置项数量须为 1~100 条');
    END IF;

    FOR v_raw IN SELECT value FROM jsonb_array_elements(p_items) LOOP
        v_index := v_index + 1;
        IF jsonb_typeof(v_raw) <> 'object' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', format('第 %s 条格式不合法', v_index));
        END IF;
        v_key := btrim(COALESCE(v_raw->>'key', ''));
        IF v_key !~ '^[a-z][a-z0-9_]{0,127}$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', format('第 %s 条键名不合法', v_index));
        END IF;
        IF v_key = ANY(v_seen) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', format('第 %s 条键名重复：%s', v_index, v_key));
        END IF;
        v_seen := array_append(v_seen, v_key);
        v_type := COALESCE(NULLIF(btrim(COALESCE(v_raw->>'valueType', '')), ''), 'string');
        IF v_type NOT IN ('string', 'number', 'select', 'multi_select', 'text', 'secret') THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', format('第 %s 条值类型不合法', v_index));
        END IF;
        v_group := COALESCE(NULLIF(btrim(COALESCE(v_raw->>'group', '')), ''), 'general');
        IF v_group !~ '^[a-z][a-z0-9_]{0,63}$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', format('第 %s 条分组不合法', v_index));
        END IF;
        v_value := COALESCE(v_raw->>'value', '');
        IF octet_length(v_value) > 131072 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', format('第 %s 条配置值超过大小上限', v_index));
        END IF;
        IF COALESCE(NULLIF(v_raw->>'status', ''), '1') !~ '^[01]$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', format('第 %s 条状态不合法', v_index));
        END IF;
        v_status := (COALESCE(NULLIF(v_raw->>'status', ''), '1'))::smallint;
        IF COALESCE(NULLIF(v_raw->>'encrypt', ''), 'false') NOT IN ('true', 'false') THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', format('第 %s 条加密标记不合法', v_index));
        END IF;
        v_encrypt := (COALESCE(NULLIF(v_raw->>'encrypt', ''), 'false'))::boolean;
        IF v_type = 'secret' THEN
            v_encrypt := TRUE;
        END IF;
        v_candidates := COALESCE(v_raw->'candidates', '[]'::jsonb);
        IF jsonb_typeof(v_candidates) <> 'array'
            OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_candidates) AS e WHERE jsonb_typeof(e) <> 'string') THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', format('第 %s 条候选项不合法', v_index));
        END IF;
        v_desc := NULLIF(btrim(COALESCE(v_raw->>'desc', '')), '');
        v_default := NULLIF(v_raw->>'defaultValue', '');
        IF NOT EXISTS (
            SELECT 1 FROM cbos.system_config AS c
            WHERE c.tenant_id = p_tenant_id AND c.config_key = v_key
        ) AND v_value = '' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', format('第 %s 条新增配置缺少值', v_index));
        END IF;
        v_normalized := v_normalized || jsonb_build_array(jsonb_build_object(
            'key', v_key, 'value', v_value, 'valueType', v_type, 'group', v_group,
            'desc', v_desc, 'defaultValue', v_default, 'candidates', v_candidates,
            'status', v_status, 'encrypt', v_encrypt
        ));
    END LOOP;

    FOR v_item IN SELECT value FROM jsonb_array_elements(v_normalized) LOOP
        v_key := v_item->>'key';
        v_type := v_item->>'valueType';
        v_group := v_item->>'group';
        v_value := COALESCE(v_item->>'value', '');
        v_desc := v_item->>'desc';
        v_default := v_item->>'defaultValue';
        v_candidates := COALESCE(v_item->'candidates', '[]'::jsonb);
        v_status := (v_item->>'status')::smallint;
        v_encrypt := (v_item->>'encrypt')::boolean;
        SELECT * INTO v_old FROM cbos.system_config AS c
        WHERE c.tenant_id = p_tenant_id AND c.config_key = v_key FOR UPDATE;
        IF FOUND THEN
            IF v_value = '' AND v_old.is_encrypted THEN
                v_new_value := v_old.config_value;
                v_encrypt := TRUE;
            ELSE
                v_new_value := v_value;
            END IF;
            IF v_old.config_value = v_new_value AND v_old.value_type = v_type AND v_old.group_key = v_group
                AND v_old.description IS NOT DISTINCT FROM v_desc
                AND v_old.default_value IS NOT DISTINCT FROM v_default
                AND v_old.candidates = v_candidates AND v_old.status = v_status
                AND v_old.is_encrypted = v_encrypt THEN
                v_unchanged := v_unchanged + 1;
                CONTINUE;
            END IF;
            UPDATE cbos.system_config AS c
            SET config_value = v_new_value, value_type = v_type, group_key = v_group,
                description = v_desc, default_value = v_default, candidates = v_candidates,
                status = v_status, is_encrypted = v_encrypt, version = c.version + 1, updated_at = NOW()
            WHERE c.id = v_old.id
            RETURNING * INTO v_new;
            INSERT INTO cbos.system_config_history
                (tenant_id, config_key, action, old_value, new_value, old_version, new_version, operator)
            VALUES (p_tenant_id, v_key, 'update', v_old.config_value, v_new.config_value, v_old.version, v_new.version, v_operator);
            v_updated := v_updated + 1;
        ELSE
            INSERT INTO cbos.system_config
                (tenant_id, config_key, config_value, value_type, group_key, description, default_value,
                 candidates, status, is_encrypted, is_system, cache_ttl_ms, version)
            VALUES (p_tenant_id, v_key, v_value, v_type, v_group, v_desc, v_default,
                    v_candidates, v_status, v_encrypt, FALSE, NULL, 1)
            RETURNING * INTO v_new;
            INSERT INTO cbos.system_config_history
                (tenant_id, config_key, action, old_value, new_value, old_version, new_version, operator)
            VALUES (p_tenant_id, v_key, 'create', NULL, v_new.config_value, NULL, 1, v_operator);
            v_created := v_created + 1;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('ok', true, 'created', v_created, 'updated', v_updated, 'unchanged', v_unchanged);
END;
$$;

REVOKE ALL ON FUNCTION public.config_import(bigint, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.config_import(bigint, jsonb, text) TO service_role;
