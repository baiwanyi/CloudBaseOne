-- ============================================================================
-- 0032_ops_cleanup_rpc：运维清理 RPC（操作日志保留期清理、过期快照对象与元数据清理）
-- 复用约定：由审计定时函数经 RdbService.rpc 调用；p_tenant_id 由调用方传入默认租户。
-- 安全：SECURITY DEFINER + 固定 search_path；撤销 PUBLIC 仅授 service_role；仅按租户与时间条件删除。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行；删除返回受影响行数，可重复调用。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.operation_log_cleanup(p_tenant_id bigint, p_retention_days integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_deleted integer := 0;
BEGIN
    IF p_retention_days IS NULL OR p_retention_days < 1 OR p_retention_days > 3650 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '日志保留天数不合法');
    END IF;
    DELETE FROM cbos.operation_log AS l
    WHERE l.tenant_id = p_tenant_id
      AND l.created_at < NOW() - (p_retention_days * INTERVAL '1 day');
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN jsonb_build_object('ok', true, 'deleted', v_deleted);
END;
$$;

CREATE OR REPLACE FUNCTION public.ops_expired_snapshots(p_tenant_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
BEGIN
    RETURN jsonb_build_object('items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', s.id, 'tenantId', s.tenant_id, 'storageKey', s.storage_key
        ) ORDER BY s.id)
        FROM (
            SELECT x.id, x.tenant_id, x.storage_key
            FROM cbos.data_snapshot AS x
            WHERE x.tenant_id = p_tenant_id
              AND (
                  x.status = 'DELETED'
                  OR (x.expired_at IS NOT NULL AND x.expired_at <= NOW())
              )
            ORDER BY x.id
            LIMIT v_limit
        ) AS s
    ), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.ops_purge_snapshots(p_tenant_id bigint, p_ids bigint[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_deleted integer := 0;
BEGIN
    IF p_ids IS NULL OR COALESCE(array_length(p_ids, 1), 0) = 0 THEN
        RETURN jsonb_build_object('ok', true, 'deleted', 0);
    END IF;
    IF array_length(p_ids, 1) > 100 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '单次清理快照数量超出上限');
    END IF;
    DELETE FROM cbos.data_snapshot AS s
    WHERE s.tenant_id = p_tenant_id
      AND s.id = ANY(p_ids)
      AND (
          s.status = 'DELETED'
          OR (s.expired_at IS NOT NULL AND s.expired_at <= NOW())
      );
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN jsonb_build_object('ok', true, 'deleted', v_deleted);
END;
$$;

REVOKE ALL ON FUNCTION public.operation_log_cleanup(bigint, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ops_expired_snapshots(bigint, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ops_purge_snapshots(bigint, bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.operation_log_cleanup(bigint, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.ops_expired_snapshots(bigint, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.ops_purge_snapshots(bigint, bigint[]) TO service_role;
