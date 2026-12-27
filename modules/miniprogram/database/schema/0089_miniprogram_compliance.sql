-- ============================================================================
-- 0089_miniprogram_compliance：小程序 PIPL 单独同意/撤回、数据可携带性与注销匿名化
-- 约定：全部按 (tenant_id, customer_id) 强制归属；同意留痕不可删除，撤回仅置 revoked_at。
-- 安全：函数 SECURITY DEFINER 且仅授 service_role；导出仅含顾客本人白名单数据，不回显 openid。
-- 幂等：CREATE OR REPLACE FUNCTION，授权前先 REVOKE FROM PUBLIC。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.member_consent_upsert(
    p_tenant_id bigint,
    p_customer_id bigint,
    p_consent_type text,
    p_version text,
    p_agreed boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_id bigint;
BEGIN
    IF p_tenant_id <= 0 OR p_customer_id <= 0
       OR p_consent_type IS NULL OR p_consent_type NOT IN ('PRIVACY_POLICY', 'PHONE_NUMBER', 'USER_AGREEMENT', 'MARKETING')
       OR p_version IS NULL OR length(p_version) = 0 OR length(p_version) > 64 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '同意记录参数不合法');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.customer WHERE tenant_id = p_tenant_id AND id = p_customer_id AND status = 1
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '顾客不存在或已注销');
    END IF;
    INSERT INTO cbos.member_consent (tenant_id, customer_id, consent_type, version, agreed_at, revoked_at)
    VALUES (p_tenant_id, p_customer_id, p_consent_type, p_version, NOW(), CASE WHEN p_agreed THEN NULL ELSE NOW() END)
    ON CONFLICT (tenant_id, customer_id, consent_type, version) DO UPDATE
        SET agreed_at = CASE WHEN p_agreed THEN NOW() ELSE cbos.member_consent.agreed_at END,
            revoked_at = CASE WHEN p_agreed THEN NULL ELSE NOW() END
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_id, 'agreed', p_agreed));
END;
$$;

CREATE OR REPLACE FUNCTION public.member_consent_list(
    p_tenant_id bigint,
    p_customer_id bigint
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = cbos, public
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'consentType', c.consent_type, 'version', c.version,
        'agreedAt', c.agreed_at, 'revokedAt', c.revoked_at
    ) ORDER BY c.agreed_at DESC), '[]'::jsonb)
    FROM cbos.member_consent AS c
    WHERE c.tenant_id = p_tenant_id AND c.customer_id = p_customer_id;
$$;

CREATE OR REPLACE FUNCTION public.member_data_export(
    p_tenant_id bigint,
    p_customer_id bigint
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
DECLARE
    v_customer jsonb;
BEGIN
    IF p_tenant_id <= 0 OR p_customer_id <= 0 THEN
        RAISE EXCEPTION 'INVALID_PARAMS';
    END IF;
    SELECT jsonb_build_object(
        'id', c.id, 'nickname', c.nickname, 'avatar', c.avatar, 'status', c.status, 'createdAt', c.created_at
    ) INTO v_customer FROM cbos.customer AS c
    WHERE c.tenant_id = p_tenant_id AND c.id = p_customer_id;
    IF v_customer IS NULL THEN RETURN NULL; END IF;
    RETURN jsonb_build_object(
        'customer', v_customer,
        'addresses', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', a.id, 'receiver', a.receiver, 'phone', a.phone,
                'region', a.region, 'detail', a.detail, 'isDefault', a.is_default
            ) ORDER BY a.id)
            FROM cbos.customer_address AS a
            WHERE a.tenant_id = p_tenant_id AND a.customer_id = p_customer_id
        ), '[]'::jsonb),
        'orders', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'orderNo', o.order_no, 'status', o.status, 'totalAmountCents', o.total_amount_cents,
                'createdAt', o.created_at
            ) ORDER BY o.created_at DESC)
            FROM cbos.orders AS o
            WHERE o.tenant_id = p_tenant_id AND o.customer_id = p_customer_id
        ), '[]'::jsonb),
        'afterSales', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', a.id, 'orderId', a.order_id, 'type', a.type, 'reason', a.reason,
                'status', a.status, 'refundAmountCents', a.refund_amount_cents
            ) ORDER BY a.created_at DESC)
            FROM cbos.after_sale_order AS a
            WHERE a.tenant_id = p_tenant_id AND a.customer_id = p_customer_id
        ), '[]'::jsonb),
        'reviews', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', r.id, 'spuId', r.spu_id, 'rating', r.rating, 'content', r.content, 'status', r.status
            ) ORDER BY r.created_at DESC)
            FROM cbos.product_review AS r
            WHERE r.tenant_id = p_tenant_id AND r.customer_id = p_customer_id
        ), '[]'::jsonb),
        'consents', public.member_consent_list(p_tenant_id, p_customer_id)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.member_anonymize(
    p_tenant_id bigint,
    p_customer_id bigint
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cbos, public
AS $$
BEGIN
    IF p_tenant_id <= 0 OR p_customer_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '注销参数不合法');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.customer WHERE tenant_id = p_tenant_id AND id = p_customer_id AND status = 1
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '顾客不存在或已注销');
    END IF;
    UPDATE cbos.customer
       SET nickname = '已注销用户', avatar = NULL, phone = NULL, union_id = NULL,
           openid = 'ANON-' || id::text || '-' || substr(md5(NOW()::text || id::text), 1, 16),
           status = 0, updated_at = NOW()
     WHERE tenant_id = p_tenant_id AND id = p_customer_id;
    UPDATE cbos.customer_address
       SET receiver = '已注销', phone = '00000000000', region = '', detail = '已注销', updated_at = NOW()
     WHERE tenant_id = p_tenant_id AND customer_id = p_customer_id;
    UPDATE cbos.orders
       SET receiver_name = '已注销', receiver_phone = '00000000000', receiver_addr = '已注销',
           address_snapshot = '{"anonymized":true}'::jsonb, updated_at = NOW()
     WHERE tenant_id = p_tenant_id AND customer_id = p_customer_id;
    UPDATE cbos.after_sale_order
       SET reason = '用户注销匿名化', updated_at = NOW()
     WHERE tenant_id = p_tenant_id AND customer_id = p_customer_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('customerId', p_customer_id, 'anonymized', true));
END;
$$;

REVOKE ALL ON FUNCTION public.member_consent_upsert(bigint, bigint, text, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.member_consent_list(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.member_data_export(bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.member_anonymize(bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.member_consent_upsert(bigint, bigint, text, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.member_consent_list(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.member_data_export(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.member_anonymize(bigint, bigint) TO service_role;
