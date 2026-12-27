-- ============================================================================
-- 0035_notify_record_get：按 ID 读取单个通知记录（内部发送返回发送结果用）
-- 复用约定：service 云函数经 RdbService.rpc 调用，返回结构与 notification_records 列表项一致。
-- 安全：SECURITY DEFINER + 固定 search_path；强制按 tenant_id 过滤；撤销 PUBLIC 仅授 service_role。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.notify_record_get(p_tenant_id bigint, p_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', r.id, 'bizKey', r.biz_key, 'templateKey', r.template_key, 'recipient', r.recipient,
        'payload', r.payload, 'status', r.status, 'retryCount', r.retry_count,
        'lastError', r.last_error,
        'sentAt', to_char(r.sent_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'createdAt', to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(r.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )
    FROM cbos.notification_record AS r
    WHERE r.tenant_id = p_tenant_id AND r.id = p_id
$$;

REVOKE ALL ON FUNCTION public.notify_record_get(bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notify_record_get(bigint, bigint) TO service_role;
