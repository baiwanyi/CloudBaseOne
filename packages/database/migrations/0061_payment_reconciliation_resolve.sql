-- ============================================================================
-- 0061_payment_reconciliation_resolve：对账差异处理标记与状态筛选
-- 复用约定：与 modules/payment/database/schema/0002_payment_rpc.sql 的最终定义保持一致；
--           本迁移面向既有库增量补齐，新库由 schema 文件直接建最终态。
-- 关键约束：reconciliation_log 增加 resolved_at/resolved_by/note 与状态 CHECK
--           (OPEN/RESOLVED/IGNORED)；resolve 仅允许 OPEN 迁移到终态，重复同终态幂等，
--           不允许改判；函数 SECURITY DEFINER，撤销 PUBLIC 仅授 service_role。
-- 幂等：ADD COLUMN IF NOT EXISTS、约束存在性判断、CREATE OR REPLACE FUNCTION 可重复执行。
-- ============================================================================

ALTER TABLE cbos.reconciliation_log ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ NULL;
ALTER TABLE cbos.reconciliation_log ADD COLUMN IF NOT EXISTS resolved_by TEXT NULL;
ALTER TABLE cbos.reconciliation_log ADD COLUMN IF NOT EXISTS note TEXT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'ck_reconciliation_status'
          AND conrelid = 'cbos.reconciliation_log'::regclass
    ) THEN
        ALTER TABLE cbos.reconciliation_log
            ADD CONSTRAINT ck_reconciliation_status CHECK (status IN ('OPEN', 'RESOLVED', 'IGNORED'));
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 函数重放：对账差异列表（含状态筛选）与处理标记
-- ----------------------------------------------------------------------------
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
    v_status TEXT := NULLIF(p_query->>'status', '');
    v_result jsonb;
BEGIN
    WITH filtered AS (
        SELECT l.* FROM cbos.reconciliation_log AS l
        WHERE l.tenant_id = p_tenant_id
          AND (v_status IS NULL OR l.status = v_status)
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
                'resolvedAt', to_char(l.resolved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'resolvedBy', l.resolved_by, 'note', l.note,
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

CREATE OR REPLACE FUNCTION public.reconciliation_resolve(
    p_tenant_id bigint,
    p_id bigint,
    p_status text,
    p_operator text,
    p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_status TEXT := NULLIF(btrim(COALESCE(p_status, '')), '');
    v_operator TEXT := NULLIF(btrim(COALESCE(p_operator, '')), '');
    v_note TEXT := LEFT(NULLIF(btrim(COALESCE(p_note, '')), ''), 512);
    v_row cbos.reconciliation_log%ROWTYPE;
    v_resolved_at TIMESTAMPTZ;
BEGIN
    IF p_id IS NULL OR v_status IS NULL OR v_status NOT IN ('RESOLVED', 'IGNORED') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '对账处理状态不合法');
    END IF;
    IF v_operator IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '处理人不能为空');
    END IF;
    SELECT * INTO v_row FROM cbos.reconciliation_log AS l
    WHERE l.tenant_id = p_tenant_id AND l.id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '对账差异不存在');
    END IF;
    IF v_row.status = v_status THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_row.id, 'status', v_row.status,
            'resolvedAt', to_char(v_row.resolved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'resolvedBy', v_row.resolved_by, 'note', v_row.note, 'isIdempotent', true
        ));
    END IF;
    IF v_row.status <> 'OPEN' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '对账差异已处理，不可更改处理结果');
    END IF;
    v_resolved_at := NOW();
    UPDATE cbos.reconciliation_log AS l
    SET status = v_status, resolved_at = v_resolved_at, resolved_by = v_operator, note = v_note
    WHERE l.tenant_id = p_tenant_id AND l.id = p_id AND l.status = 'OPEN';
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', p_id, 'status', v_status,
        'resolvedAt', to_char(v_resolved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'resolvedBy', v_operator, 'note', v_note, 'isIdempotent', false
    ));
END;
$$;

-- ----------------------------------------------------------------------------
-- 权限授权：撤销 PUBLIC，仅 service_role 可执行
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.reconciliation_list (bigint, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reconciliation_resolve (bigint, bigint, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reconciliation_list (bigint, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.reconciliation_resolve (bigint, bigint, text, text, text) TO service_role;
