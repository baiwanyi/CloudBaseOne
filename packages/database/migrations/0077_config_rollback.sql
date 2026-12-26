-- ============================================================================
-- 0077_config_rollback：配置历史回滚（历史动作新增 rollback + config_rollback RPC）
-- 复用约定：以 system_config_history.old_value 恢复配置值，成功时递增 version 并追加 rollback 历史。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；仅按租户与历史 ID 定位。
-- 幂等：约束先 DROP 后 ADD；函数 CREATE OR REPLACE，授权语句可重复执行。
-- ============================================================================

ALTER TABLE cbos.system_config_history DROP CONSTRAINT IF EXISTS ck_system_config_history_action;
ALTER TABLE cbos.system_config_history
    ADD CONSTRAINT ck_system_config_history_action
    CHECK (action IN ('create', 'update', 'toggle', 'delete', 'rollback'));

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

REVOKE ALL ON FUNCTION public.config_rollback(bigint, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.config_rollback(bigint, bigint, text) TO service_role;
