-- ============================================================================
-- 0092_printer_store_scope：按门店打印机配置下发 TCP 允许 IP 前缀
-- 约定：仅从 printer_config.device_key 解析 IP 前三段前缀，按 tenant_id 隔离，不返回打印机密码。
-- 安全：SECURITY DEFINER 且仅授 service_role；端侧 writeTcp9100 仍做局域内网段与前缀双重校验。
-- 幂等：CREATE OR REPLACE FUNCTION。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.print_task_pending_with_scope(
    p_tenant_id bigint,
    p_limit integer
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = cbos, public
AS $$
    SELECT jsonb_build_object('items', COALESCE(jsonb_agg(jsonb_build_object(
        'id', s.id, 'orderId', s.order_id, 'printType', s.print_type,
        'contentSnapshot', s.content_snapshot, 'protocol', s.protocol,
        'deviceKey', s.device_key, 'printerStoreId', s.printer_store_id,
        'retryCount', s.retry_count,
        'allowedPrefixes', CASE
            WHEN s.protocol = 'TCP_9100' AND s.device_key ~ '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+'
            THEN jsonb_build_array(
                (regexp_match(s.device_key, '^([0-9]+\.[0-9]+\.[0-9]+)\.'))[1] || '.'
            )
            ELSE '[]'::jsonb
        END
    ) ORDER BY s.id ASC), '[]'::jsonb))
    FROM (
        SELECT t.*, p.protocol, p.device_key, p.store_id AS printer_store_id
        FROM cbos.print_task AS t
        LEFT JOIN cbos.printer_config AS p
            ON p.id = t.printer_id AND p.tenant_id = t.tenant_id AND p.status = 1
        WHERE t.tenant_id = p_tenant_id AND t.status = 0
        ORDER BY t.id ASC
        LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100)
    ) AS s;
$$;

REVOKE ALL ON FUNCTION public.print_task_pending_with_scope(bigint, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.print_task_pending_with_scope(bigint, integer) TO service_role;
