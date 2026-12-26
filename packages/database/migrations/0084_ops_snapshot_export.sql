-- ============================================================================
-- 0034_ops_snapshot_export：租户数据快照导出 RPC（白名单业务表 + 敏感字段掩码）
-- 复用约定：system 云函数创建快照时经 RdbService.rpc 调用，结果加密上传至 cms 云存储。
-- 安全：SECURITY DEFINER + 固定 search_path；仅导出白名单表且每表强制按 tenant_id 过滤；
--       复用 _ops_mask_jsonb 掩码敏感键；不含租户用户、凭证配置、运维日志与旧集合表。
-- 幂等：CREATE OR REPLACE FUNCTION 可重复执行；撤销 PUBLIC 仅授 service_role。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ops_snapshot_export(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_tables text[] := ARRAY[
        'system_config', 'system_config_history', 'store',
        'products', 'product_categories', 'product_brands', 'product_skus', 'product_sku_templates',
        'product_attributes', 'product_attribute_groups', 'product_attribute_values',
        'product_category_attributes', 'product_spu_attributes', 'product_price_logs',
        'orders', 'order_items', 'refund', 'delivery', 'payment',
        'sku_store_stock', 'stock_inbound', 'stock_alert', 'stock_log', 'recipe',
        'customer', 'member_level', 'member_point_log', 'member_wallet', 'member_wallet_ledger',
        'member_growth_log', 'member_consent',
        'notify_template_config', 'notification_record',
        'file', 'file_relation',
        'posts', 'postmeta', 'terms', 'term_taxonomy', 'term_relationships', 'termmeta',
        'static_sites', 'static_site_templates', 'static_site_contents', 'static_site_builds',
        'static_site_build_pages',
        'scene_products', 'agent_product_scopes', 'agent_sales_records', 'reconciliation_log'
    ];
    v_table text;
    v_rows jsonb;
    v_data jsonb := '{}'::jsonb;
BEGIN
    IF p_tenant_id IS NULL OR p_tenant_id <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '租户不合法');
    END IF;
    FOREACH v_table IN ARRAY v_tables LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM pg_catalog.pg_attribute AS a
            JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid
            JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
            WHERE n.nspname = 'cbos'
              AND c.relname = v_table
              AND a.attname = 'tenant_id'
              AND a.attnum > 0
              AND NOT a.attisdropped
        ) THEN
            CONTINUE;
        END IF;
        EXECUTE format(
            'SELECT COALESCE(jsonb_agg(public._ops_mask_jsonb(to_jsonb(t))), ''[]''::jsonb) FROM cbos.%I AS t WHERE t.tenant_id = $1',
            v_table
        ) INTO v_rows USING p_tenant_id;
        v_data := v_data || jsonb_build_object(v_table, v_rows);
    END LOOP;
    RETURN jsonb_build_object(
        'ok', true,
        'data', jsonb_build_object(
            'tenantId', p_tenant_id,
            'generatedAt', public._ops_iso_ts(NOW()),
            'tables', v_data
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.ops_snapshot_export(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ops_snapshot_export(bigint) TO service_role;
