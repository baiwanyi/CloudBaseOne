-- ============================================================================
-- 0013_config_rpc：系统配置域 RPC（列表/读取/创建/更新/启停/删除/公开批读/历史）
-- 复用约定：云函数经 RdbService.rpc 调用；p_tenant_id 必须由服务端身份推导传入，禁止客户端直传。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC，仅授 service_role；入参校验后再写；
--       version 乐观锁 CAS，更新/启停/删除均记录历史；系统内置项拒绝删除。
-- 幂等：CREATE OR REPLACE 可重复执行；表与序列授权幂等。
-- ============================================================================

CREATE OR REPLACE FUNCTION public._config_item_json(p_config cbos.system_config)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'key', p_config.config_key,
        'value', p_config.config_value,
        'valueType', p_config.value_type,
        'group', p_config.group_key,
        'desc', p_config.description,
        'defaultValue', p_config.default_value,
        'candidates', p_config.candidates,
        'status', p_config.status,
        'isEncrypted', p_config.is_encrypted,
        'isSystem', p_config.is_system,
        'cacheTtlMs', p_config.cache_ttl_ms,
        'version', p_config.version,
        'createdAt', FLOOR(EXTRACT(EPOCH FROM p_config.created_at) * 1000)::bigint,
        'updatedAt', FLOOR(EXTRACT(EPOCH FROM p_config.updated_at) * 1000)::bigint
    )
$$;

CREATE OR REPLACE FUNCTION public.config_list(p_tenant_id bigint, p_group text, p_keyword text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'items',
        COALESCE((
            SELECT jsonb_agg(public._config_item_json(c) ORDER BY c.group_key, c.config_key)
            FROM cbos.system_config AS c
            WHERE c.tenant_id = p_tenant_id
              AND (COALESCE(p_group, '') = '' OR c.group_key = p_group)
              AND (
                  COALESCE(p_keyword, '') = ''
                  OR strpos(lower(c.config_key), lower(p_keyword)) > 0
                  OR strpos(lower(COALESCE(c.description, '')), lower(p_keyword)) > 0
              )
        ), '[]'::jsonb)
    )
$$;

CREATE OR REPLACE FUNCTION public.config_get(p_tenant_id bigint, p_key text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT public._config_item_json(c)
    FROM cbos.system_config AS c
    WHERE c.tenant_id = p_tenant_id AND c.config_key = p_key
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.config_create(
    p_tenant_id bigint,
    p_key text,
    p_payload jsonb,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_value text;
    v_type text;
    v_group text;
    v_desc text;
    v_default text;
    v_candidates jsonb;
    v_status smallint;
    v_encrypt boolean;
    v_is_system boolean;
    v_ttl integer;
    v_item cbos.system_config%ROWTYPE;
    v_operator text := LEFT(NULLIF(btrim(COALESCE(p_operator, '')), ''), 128);
BEGIN
    IF p_key IS NULL OR p_key !~ '^[a-z][a-z0-9_]{0,127}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_KEY');
    END IF;
    v_type := COALESCE(NULLIF(v_payload->>'valueType', ''), 'string');
    IF v_type NOT IN ('string', 'number', 'select', 'multi_select', 'text', 'secret') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_VALUE_TYPE');
    END IF;
    v_group := COALESCE(NULLIF(v_payload->>'group', ''), 'general');
    IF v_group !~ '^[a-z][a-z0-9_]{0,63}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_GROUP');
    END IF;
    IF v_payload ? 'candidates' THEN
        v_candidates := COALESCE(v_payload->'candidates', '[]'::jsonb);
    ELSE
        v_candidates := '[]'::jsonb;
    END IF;
    IF jsonb_typeof(v_candidates) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_CANDIDATES');
    END IF;
    IF v_payload ? 'status' THEN
        IF COALESCE(v_payload->>'status', '') !~ '^[01]$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATUS');
        END IF;
        v_status := (v_payload->>'status')::smallint;
    ELSE
        v_status := 1;
    END IF;
    IF v_payload ? 'encrypt' THEN
        IF COALESCE(v_payload->>'encrypt', '') NOT IN ('true', 'false') THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ENCRYPT');
        END IF;
        v_encrypt := (v_payload->>'encrypt')::boolean;
    ELSE
        v_encrypt := FALSE;
    END IF;
    IF v_payload ? 'cacheTtlMs' AND COALESCE(v_payload->>'cacheTtlMs', '') <> '' THEN
        IF v_payload->>'cacheTtlMs' !~ '^[0-9]{1,9}$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_CACHE_TTL');
        END IF;
        v_ttl := (v_payload->>'cacheTtlMs')::integer;
    ELSE
        v_ttl := NULL;
    END IF;
    v_value := COALESCE(v_payload->>'value', '');
    v_desc := NULLIF(v_payload->>'description', '');
    v_default := NULLIF(v_payload->>'defaultValue', '');
    IF v_payload ? 'isSystem' THEN
        IF COALESCE(v_payload->>'isSystem', '') NOT IN ('true', 'false') THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_IS_SYSTEM');
        END IF;
        v_is_system := (v_payload->>'isSystem')::boolean;
    ELSE
        v_is_system := FALSE;
    END IF;
    IF v_type = 'secret' THEN v_encrypt := TRUE; END IF;

    INSERT INTO cbos.system_config
        (tenant_id, config_key, config_value, value_type, group_key, description, default_value,
         candidates, status, is_encrypted, is_system, cache_ttl_ms, version)
    VALUES
        (p_tenant_id, p_key, v_value, v_type, v_group, v_desc, v_default,
         v_candidates, v_status, v_encrypt, v_is_system, v_ttl, 1)
    ON CONFLICT (tenant_id, config_key) DO NOTHING
    RETURNING * INTO v_item;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'DUPLICATE_KEY');
    END IF;

    INSERT INTO cbos.system_config_history
        (tenant_id, config_key, action, old_value, new_value, old_version, new_version, operator)
    VALUES (p_tenant_id, p_key, 'create', NULL, v_item.config_value, NULL, v_item.version, v_operator);

    RETURN jsonb_build_object('ok', true, 'item', public._config_item_json(v_item));
END;
$$;

CREATE OR REPLACE FUNCTION public.config_update(
    p_tenant_id bigint,
    p_key text,
    p_expected_version integer,
    p_payload jsonb,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_payload jsonb := COALESCE(p_payload, '{}'::jsonb);
    v_old cbos.system_config%ROWTYPE;
    v_new cbos.system_config%ROWTYPE;
    v_value text;
    v_type text;
    v_group text;
    v_desc text;
    v_default text;
    v_candidates jsonb;
    v_status smallint;
    v_encrypt boolean;
    v_ttl integer;
    v_operator text := LEFT(NULLIF(btrim(COALESCE(p_operator, '')), ''), 128);
BEGIN
    SELECT * INTO v_old
    FROM cbos.system_config AS c
    WHERE c.tenant_id = p_tenant_id AND c.config_key = p_key
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    END IF;
    IF v_old.version <> p_expected_version THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT', 'version', v_old.version);
    END IF;

    v_value := v_old.config_value;
    v_type := v_old.value_type;
    v_group := v_old.group_key;
    v_desc := v_old.description;
    v_default := v_old.default_value;
    v_candidates := v_old.candidates;
    v_status := v_old.status;
    v_encrypt := v_old.is_encrypted;
    v_ttl := v_old.cache_ttl_ms;

    IF v_payload ? 'value' THEN
        v_value := COALESCE(v_payload->>'value', '');
    END IF;
    IF v_payload ? 'valueType' THEN
        IF COALESCE(v_payload->>'valueType', '') NOT IN ('string', 'number', 'select', 'multi_select', 'text', 'secret') THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_VALUE_TYPE');
        END IF;
        v_type := v_payload->>'valueType';
    END IF;
    IF v_payload ? 'group' THEN
        IF COALESCE(v_payload->>'group', '') !~ '^[a-z][a-z0-9_]{0,63}$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_GROUP');
        END IF;
        v_group := v_payload->>'group';
    END IF;
    IF v_payload ? 'description' THEN
        v_desc := NULLIF(v_payload->>'description', '');
    END IF;
    IF v_payload ? 'defaultValue' THEN
        v_default := NULLIF(v_payload->>'defaultValue', '');
    END IF;
    IF v_payload ? 'candidates' THEN
        v_candidates := COALESCE(v_payload->'candidates', '[]'::jsonb);
        IF jsonb_typeof(v_candidates) <> 'array' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_CANDIDATES');
        END IF;
    END IF;
    IF v_payload ? 'status' THEN
        IF COALESCE(v_payload->>'status', '') !~ '^[01]$' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATUS');
        END IF;
        v_status := (v_payload->>'status')::smallint;
    END IF;
    IF v_payload ? 'encrypt' THEN
        IF COALESCE(v_payload->>'encrypt', '') NOT IN ('true', 'false') THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ENCRYPT');
        END IF;
        v_encrypt := (v_payload->>'encrypt')::boolean;
    END IF;
    IF v_payload ? 'cacheTtlMs' THEN
        IF COALESCE(v_payload->>'cacheTtlMs', '') = '' THEN
            v_ttl := NULL;
        ELSE
            IF v_payload->>'cacheTtlMs' !~ '^[0-9]{1,9}$' THEN
                RETURN jsonb_build_object('ok', false, 'code', 'INVALID_CACHE_TTL');
            END IF;
            v_ttl := (v_payload->>'cacheTtlMs')::integer;
        END IF;
    END IF;
    IF v_type = 'secret' THEN v_encrypt := TRUE; END IF;

    UPDATE cbos.system_config AS c
    SET config_value = v_value,
        value_type = v_type,
        group_key = v_group,
        description = v_desc,
        default_value = v_default,
        candidates = v_candidates,
        status = v_status,
        is_encrypted = v_encrypt,
        cache_ttl_ms = v_ttl,
        version = c.version + 1,
        updated_at = NOW()
    WHERE c.id = v_old.id AND c.version = p_expected_version
    RETURNING * INTO v_new;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT');
    END IF;

    INSERT INTO cbos.system_config_history
        (tenant_id, config_key, action, old_value, new_value, old_version, new_version, operator)
    VALUES (p_tenant_id, p_key, 'update', v_old.config_value, v_new.config_value, v_old.version, v_new.version, v_operator);

    RETURN jsonb_build_object('ok', true, 'item', public._config_item_json(v_new));
END;
$$;

CREATE OR REPLACE FUNCTION public.config_toggle(
    p_tenant_id bigint,
    p_key text,
    p_expected_version integer,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_old cbos.system_config%ROWTYPE;
    v_new cbos.system_config%ROWTYPE;
    v_operator text := LEFT(NULLIF(btrim(COALESCE(p_operator, '')), ''), 128);
BEGIN
    SELECT * INTO v_old
    FROM cbos.system_config AS c
    WHERE c.tenant_id = p_tenant_id AND c.config_key = p_key
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    END IF;
    IF v_old.version <> p_expected_version THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT', 'version', v_old.version);
    END IF;

    UPDATE cbos.system_config AS c
    SET status = CASE WHEN v_old.status = 1 THEN 0 ELSE 1 END,
        version = c.version + 1,
        updated_at = NOW()
    WHERE c.id = v_old.id AND c.version = p_expected_version
    RETURNING * INTO v_new;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT');
    END IF;

    INSERT INTO cbos.system_config_history
        (tenant_id, config_key, action, old_value, new_value, old_version, new_version, operator)
    VALUES (p_tenant_id, p_key, 'toggle', v_old.config_value, v_new.config_value, v_old.version, v_new.version, v_operator);

    RETURN jsonb_build_object('ok', true, 'item', public._config_item_json(v_new));
END;
$$;

CREATE OR REPLACE FUNCTION public.config_delete(
    p_tenant_id bigint,
    p_key text,
    p_expected_version integer,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_old cbos.system_config%ROWTYPE;
    v_operator text := LEFT(NULLIF(btrim(COALESCE(p_operator, '')), ''), 128);
BEGIN
    SELECT * INTO v_old
    FROM cbos.system_config AS c
    WHERE c.tenant_id = p_tenant_id AND c.config_key = p_key
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    END IF;
    IF v_old.is_system THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SYSTEM_PROTECTED');
    END IF;
    IF v_old.version <> p_expected_version THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT', 'version', v_old.version);
    END IF;

    DELETE FROM cbos.system_config AS c WHERE c.id = v_old.id;

    INSERT INTO cbos.system_config_history
        (tenant_id, config_key, action, old_value, new_value, old_version, new_version, operator)
    VALUES (p_tenant_id, p_key, 'delete', v_old.config_value, NULL, v_old.version, NULL, v_operator);

    RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.config_public_values(p_tenant_id bigint, p_keys text[])
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_object_agg(c.config_key, c.config_value), '{}'::jsonb)
    FROM cbos.system_config AS c
    WHERE c.tenant_id = p_tenant_id
      AND c.status = 1
      AND c.is_encrypted = FALSE
      AND p_keys IS NOT NULL
      AND c.config_key = ANY (p_keys)
$$;

CREATE OR REPLACE FUNCTION public.config_history_list(
    p_tenant_id bigint,
    p_key text,
    p_limit integer,
    p_offset integer
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH filtered AS (
        SELECT h.*
        FROM cbos.system_config_history AS h
        WHERE h.tenant_id = p_tenant_id
          AND (COALESCE(p_key, '') = '' OR h.config_key = p_key)
    ), paged AS (
        SELECT *
        FROM filtered
        ORDER BY created_at DESC, id DESC
        LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 100))
        OFFSET GREATEST(COALESCE(p_offset, 0), 0)
    )
    SELECT jsonb_build_object(
        'total', (SELECT count(*) FROM filtered),
        'list', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', id,
                'key', config_key,
                'action', action,
                'oldValue', old_value,
                'newValue', new_value,
                'oldVersion', old_version,
                'newVersion', new_version,
                'operator', operator,
                'createdAt', FLOOR(EXTRACT(EPOCH FROM created_at) * 1000)::bigint
            ) ORDER BY created_at DESC, id DESC)
            FROM paged
        ), '[]'::jsonb)
    )
$$;

REVOKE ALL ON FUNCTION public._config_item_json(cbos.system_config) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.config_list(bigint, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.config_get(bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.config_create(bigint, text, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.config_update(bigint, text, integer, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.config_toggle(bigint, text, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.config_delete(bigint, text, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.config_public_values(bigint, text[]) FROM PUBLIC;
CREATE OR REPLACE FUNCTION public.config_rollback(
    p_tenant_id bigint,
    p_history_id bigint,
    p_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_history cbos.system_config_history%ROWTYPE;
    v_current cbos.system_config%ROWTYPE;
    v_new cbos.system_config%ROWTYPE;
    v_operator text := LEFT(NULLIF(btrim(COALESCE(p_operator, '')), ''), 128);
BEGIN
    IF p_history_id IS NULL OR p_history_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '历史记录不存在');
    END IF;
    SELECT * INTO v_history
    FROM cbos.system_config_history AS h
    WHERE h.tenant_id = p_tenant_id AND h.id = p_history_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '历史记录不存在');
    END IF;
    IF v_history.old_value IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ROLLBACK_UNAVAILABLE', 'message', '该历史记录没有可回滚的旧值');
    END IF;
    SELECT * INTO v_current
    FROM cbos.system_config AS c
    WHERE c.tenant_id = p_tenant_id AND c.config_key = v_history.config_key
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '配置不存在或已删除');
    END IF;
    IF v_current.config_value IS NOT DISTINCT FROM v_history.old_value THEN
        RETURN jsonb_build_object('ok', true, 'item', public._config_item_json(v_current), 'changed', false);
    END IF;
    UPDATE cbos.system_config AS c
    SET config_value = v_history.old_value,
        version = c.version + 1,
        updated_at = NOW()
    WHERE c.id = v_current.id
    RETURNING * INTO v_new;
    INSERT INTO cbos.system_config_history
        (tenant_id, config_key, action, old_value, new_value, old_version, new_version, operator)
    VALUES
        (p_tenant_id, v_current.config_key, 'rollback', v_current.config_value, v_new.config_value,
         v_current.version, v_new.version, v_operator);
    RETURN jsonb_build_object('ok', true, 'item', public._config_item_json(v_new), 'changed', true);
END;
$$;

REVOKE ALL ON FUNCTION public.config_history_list(bigint, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.config_rollback(bigint, bigint, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.config_list(bigint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.config_get(bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.config_create(bigint, text, jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.config_update(bigint, text, integer, jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.config_toggle(bigint, text, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.config_delete(bigint, text, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.config_public_values(bigint, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.config_history_list(bigint, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.config_rollback(bigint, bigint, text) TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE cbos.system_config, cbos.system_config_history TO service_role;
GRANT USAGE, SELECT ON SEQUENCE cbos.system_config_id_seq, cbos.system_config_history_id_seq TO service_role;
