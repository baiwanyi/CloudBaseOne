-- ============================================================================
-- 0004_config：系统配置、配置 RPC、公开配置与配置导入最终态
-- 归纳来源：0012_config_domain、0013_config_rpc、0014_public_option、0029_config_import
-- 约束：按文件名升序执行；租户归属表启用 FORCE RLS，RPC 为 SECURITY DEFINER 且仅授 service_role；
--       业务查询一律参数化，禁止 SQL 拼接，tenant_id 由云函数按登录会话推导。
-- ============================================================================

-- ============================================================================
-- 0012_config_domain：系统配置域表（system_config / system_config_history）
-- 约定：配置键租户内唯一；version 为乐观锁；secret 值由应用层 AES-256-GCM 加密后存入 config_value。
-- 安全：两表启用 ENABLE + FORCE RLS，策略按 current_setting('app.current_tenant', true)::bigint；
--       键名与分组仅允许小写字母开头的小写字母/数字/下划线，避免非法键与注入。
-- 幂等：CREATE TABLE / INDEX 使用 IF NOT EXISTS，策略先 DROP 后建。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.system_config (
    id             BIGSERIAL PRIMARY KEY,
    tenant_id      BIGINT NOT NULL,
    config_key     TEXT NOT NULL,
    config_value   TEXT NOT NULL DEFAULT '',
    value_type     TEXT NOT NULL DEFAULT 'string',
    group_key      TEXT NOT NULL DEFAULT 'general',
    description    TEXT NULL,
    default_value  TEXT NULL,
    candidates     JSONB NOT NULL DEFAULT '[]'::jsonb,
    status         SMALLINT NOT NULL DEFAULT 1,
    is_encrypted   BOOLEAN NOT NULL DEFAULT FALSE,
    is_system      BOOLEAN NOT NULL DEFAULT FALSE,
    cache_ttl_ms   INTEGER NULL,
    version        INTEGER NOT NULL DEFAULT 1,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_system_config_key UNIQUE (tenant_id, config_key),
    CONSTRAINT ck_system_config_key CHECK (config_key ~ '^[a-z][a-z0-9_]{0,127}$'),
    CONSTRAINT ck_system_config_group CHECK (group_key ~ '^[a-z][a-z0-9_]{0,63}$'),
    CONSTRAINT ck_system_config_type CHECK (value_type IN ('string', 'number', 'select', 'multi_select', 'text', 'secret')),
    CONSTRAINT ck_system_config_status CHECK (status IN (0, 1)),
    CONSTRAINT ck_system_config_candidates CHECK (jsonb_typeof(candidates) = 'array'),
    CONSTRAINT ck_system_config_version CHECK (version >= 1),
    CONSTRAINT ck_system_config_ttl CHECK (cache_ttl_ms IS NULL OR cache_ttl_ms >= 0)
);
CREATE INDEX IF NOT EXISTS idx_system_config_group ON cbos.system_config (tenant_id, group_key, status);

CREATE TABLE IF NOT EXISTS cbos.system_config_history (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    BIGINT NOT NULL,
    config_key   TEXT NOT NULL,
    action       TEXT NOT NULL,
    old_value    TEXT NULL,
    new_value    TEXT NULL,
    old_version  INTEGER NULL,
    new_version  INTEGER NULL,
    operator     TEXT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_system_config_history_action CHECK (action IN ('create', 'update', 'toggle', 'delete', 'rollback'))
);
CREATE INDEX IF NOT EXISTS idx_system_config_history_key ON cbos.system_config_history (tenant_id, config_key, created_at DESC);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['system_config', 'system_config_history'] LOOP
        EXECUTE format('ALTER TABLE cbos.%I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON cbos.%I', tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON cbos.%I USING (tenant_id = current_setting(''app.current_tenant'', true)::bigint) '
            || 'WITH CHECK (tenant_id = current_setting(''app.current_tenant'', true)::bigint)',
            tbl
        );
    END LOOP;
END $$;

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

-- ============================================================================
-- 0014_public_option：公开配置白名单表与 RPC（运行时控制匿名读取边界）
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

REVOKE ALL ON FUNCTION public.public_option_list (bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_option_grant (bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_option_revoke (bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_option_list (bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.public_option_grant (bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.public_option_revoke (bigint, text) TO service_role;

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
