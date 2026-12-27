-- ============================================================================
-- 0051_product_review：商品评价域（评价 / 图片 / 商家回复 / 统计）
-- 约定：评价以 (tenant_id, order_id, spu_id, sku_id) 唯一承担幂等；一单一 SKU 一评；
--       顾客提交后进入待审核，审核通过后公开可见；统计由聚合 RPC 实时计算不另存冗余表。
-- 安全：三表启用 ENABLE + FORCE RLS 与 tenant_isolation；公开查询仅返回已通过评价且不泄露订单与顾客标识。
-- ============================================================================

CREATE TABLE IF NOT EXISTS cbos.product_review (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    customer_id BIGINT NOT NULL REFERENCES cbos.customer (id) ON DELETE CASCADE,
    order_id    BIGINT NOT NULL REFERENCES cbos.orders (id) ON DELETE CASCADE,
    spu_id      BIGINT NOT NULL,
    sku_id      BIGINT NOT NULL,
    rating      SMALLINT NOT NULL,
    content     TEXT NOT NULL,
    status      SMALLINT NOT NULL DEFAULT 0,
    audit_by    TEXT NULL,
    audited_at  TIMESTAMPTZ NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_review_order_sku UNIQUE (tenant_id, order_id, spu_id, sku_id),
    CONSTRAINT ck_product_review_rating CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT ck_product_review_status CHECK (status IN (0, 1, 2)),
    CONSTRAINT ck_product_review_content CHECK (char_length(btrim(content)) BETWEEN 1 AND 1000)
);
CREATE INDEX IF NOT EXISTS idx_product_review_queue ON cbos.product_review (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_review_spu ON cbos.product_review (tenant_id, spu_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS cbos.review_image (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    review_id  BIGINT NOT NULL REFERENCES cbos.product_review (id) ON DELETE CASCADE,
    file_id    BIGINT NOT NULL,
    sort       INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_review_image UNIQUE (tenant_id, review_id, file_id)
);

CREATE TABLE IF NOT EXISTS cbos.review_reply (
    id         BIGSERIAL PRIMARY KEY,
    tenant_id  BIGINT NOT NULL,
    review_id  BIGINT NOT NULL REFERENCES cbos.product_review (id) ON DELETE CASCADE,
    content    TEXT NOT NULL,
    operator   TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_review_reply UNIQUE (tenant_id, review_id),
    CONSTRAINT ck_review_reply_content CHECK (char_length(btrim(content)) BETWEEN 1 AND 1000)
);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['product_review', 'review_image', 'review_reply'] LOOP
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

-- 顾客提交评价：仅已完成商城订单且购买过该 SKU，重复提交按唯一键幂等
CREATE OR REPLACE FUNCTION public.review_submit(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_order_id BIGINT := NULLIF(p_payload->>'orderId', '')::bigint;
    v_customer_id BIGINT := NULLIF(p_payload->>'customerId', '')::bigint;
    v_sku_id BIGINT := NULLIF(p_payload->>'skuId', '')::bigint;
    v_rating SMALLINT := NULLIF(p_payload->>'rating', '')::smallint;
    v_content TEXT := btrim(COALESCE(p_payload->>'content', ''));
    v_images JSONB := COALESCE(p_payload->'imageFileIds', '[]'::jsonb);
    v_image JSONB;
    v_file_id BIGINT;
    v_order cbos.orders%ROWTYPE;
    v_existing cbos.product_review%ROWTYPE;
    v_id BIGINT;
BEGIN
    IF v_order_id IS NULL OR v_customer_id IS NULL OR v_sku_id IS NULL
       OR v_rating IS NULL OR v_rating NOT BETWEEN 1 AND 5
       OR v_content = '' OR char_length(v_content) > 1000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '评价参数不合法');
    END IF;
    IF v_images IS NOT NULL AND jsonb_typeof(v_images) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '评价图片列表不合法');
    END IF;
    SELECT * INTO v_order FROM cbos.orders AS o
    WHERE o.tenant_id = p_tenant_id AND o.id = v_order_id FOR UPDATE;
    IF NOT FOUND OR v_order.channel <> 'MALL' OR v_order.customer_id IS DISTINCT FROM v_customer_id
       OR v_order.status <> 4 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '仅已完成商城订单的顾客可提交评价');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.order_items AS i
        WHERE i.tenant_id = p_tenant_id AND i.order_id = v_order_id AND i.sku_id = v_sku_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', 'SKU 不属于当前订单');
    END IF;
    SELECT * INTO v_existing FROM cbos.product_review AS r
    WHERE r.tenant_id = p_tenant_id AND r.order_id = v_order_id
      AND r.spu_id = (SELECT spu_id FROM cbos.order_items WHERE tenant_id = p_tenant_id AND order_id = v_order_id AND sku_id = v_sku_id LIMIT 1)
      AND r.sku_id = v_sku_id;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
            'id', v_existing.id, 'status', v_existing.status, 'isIdempotent', true
        ));
    END IF;
    INSERT INTO cbos.product_review
        (tenant_id, customer_id, order_id, spu_id, sku_id, rating, content, status)
    SELECT p_tenant_id, v_customer_id, v_order_id, i.spu_id, v_sku_id, v_rating, v_content, 0
    FROM cbos.order_items AS i
    WHERE i.tenant_id = p_tenant_id AND i.order_id = v_order_id AND i.sku_id = v_sku_id LIMIT 1
    RETURNING id INTO v_id;
    FOR v_image IN SELECT value FROM jsonb_array_elements(v_images) LOOP
        v_file_id := NULLIF(v_image->>'fileId', '')::bigint;
        IF v_file_id IS NOT NULL AND v_file_id > 0 THEN
            INSERT INTO cbos.review_image (tenant_id, review_id, file_id, sort)
            VALUES (p_tenant_id, v_id, v_file_id, COALESCE(NULLIF(v_image->>'sort', '')::integer, 0))
            ON CONFLICT (tenant_id, review_id, file_id) DO NOTHING;
        END IF;
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'status', 0, 'isIdempotent', false
    ));
END;
$$;

-- 评价审核：0 待审核 → 1 通过 / 2 拒绝
CREATE OR REPLACE FUNCTION public.review_audit(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id BIGINT := NULLIF(p_payload->>'id', '')::bigint;
    v_status SMALLINT := NULLIF(p_payload->>'status', '')::smallint;
    v_audit_by TEXT := LEFT(btrim(COALESCE(p_payload->>'auditBy', '')), 128);
    v_row cbos.product_review%ROWTYPE;
BEGIN
    IF v_id IS NULL OR v_status NOT IN (1, 2) OR v_audit_by = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '审核参数不合法');
    END IF;
    SELECT * INTO v_row FROM cbos.product_review AS r
    WHERE r.tenant_id = p_tenant_id AND r.id = v_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '评价不存在');
    END IF;
    IF v_row.status <> 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CONFLICT', 'message', '评价当前状态不允许审核');
    END IF;
    UPDATE cbos.product_review AS r
       SET status = v_status, audit_by = v_audit_by, audited_at = NOW(), updated_at = NOW()
     WHERE r.id = v_id AND r.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
        'id', v_id, 'status', v_status, 'isIdempotent', false
    ));
END;
$$;

-- 商家回复：仅已通过评价可回复，按评价唯一
CREATE OR REPLACE FUNCTION public.review_reply_upsert(p_tenant_id bigint, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_review_id BIGINT := NULLIF(p_payload->>'reviewId', '')::bigint;
    v_content TEXT := btrim(COALESCE(p_payload->>'content', ''));
    v_operator TEXT := LEFT(btrim(COALESCE(p_payload->>'operator', '')), 128);
BEGIN
    IF v_review_id IS NULL OR v_content = '' OR char_length(v_content) > 1000 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '回复参数不合法');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cbos.product_review AS r
        WHERE r.tenant_id = p_tenant_id AND r.id = v_review_id AND r.status = 1
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '仅已通过评价可回复');
    END IF;
    INSERT INTO cbos.review_reply (tenant_id, review_id, content, operator)
    VALUES (p_tenant_id, v_review_id, v_content, v_operator)
    ON CONFLICT (tenant_id, review_id) DO UPDATE
        SET content = EXCLUDED.content, operator = EXCLUDED.operator, updated_at = NOW();
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('reviewId', v_review_id, 'content', v_content));
END;
$$;

-- 管理端审核队列：按状态与商品分页
CREATE OR REPLACE FUNCTION public.review_list(p_tenant_id bigint, p_query jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_query jsonb := COALESCE(p_query, '{}'::jsonb);
    v_status SMALLINT := NULLIF(v_query->>'status', '')::smallint;
    v_spu_id BIGINT := NULLIF(v_query->>'spuId', '')::bigint;
    v_page INTEGER := GREATEST(COALESCE(NULLIF(v_query->>'page', '')::integer, 1), 1);
    v_page_size INTEGER := LEAST(GREATEST(COALESCE(NULLIF(v_query->>'pageSize', '')::integer, 20), 1), 100);
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_result jsonb;
BEGIN
    IF v_status IS NOT NULL AND v_status NOT IN (0, 1, 2) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '评价状态不合法');
    END IF;
    WITH filtered AS (
        SELECT r.* FROM cbos.product_review AS r
        WHERE r.tenant_id = p_tenant_id
          AND (v_status IS NULL OR r.status = v_status)
          AND (v_spu_id IS NULL OR r.spu_id = v_spu_id)
    )
    SELECT jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', r.id, 'orderId', r.order_id, 'spuId', r.spu_id, 'skuId', r.sku_id,
                'rating', r.rating, 'content', r.content, 'status', r.status,
                'auditBy', r.audit_by,
                'imageFileIds', COALESCE((
                    SELECT jsonb_agg(i.file_id ORDER BY i.sort, i.id) FROM cbos.review_image AS i
                    WHERE i.tenant_id = r.tenant_id AND i.review_id = r.id
                ), '[]'::jsonb),
                'reply', (
                    SELECT jsonb_build_object('content', p.content, 'operator', p.operator, 'createdAt',
                        to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
                    FROM cbos.review_reply AS p WHERE p.tenant_id = r.tenant_id AND p.review_id = r.id LIMIT 1
                ),
                'createdAt', to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY r.created_at DESC, r.id DESC)
            FROM (SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT v_page_size OFFSET v_offset) AS r
        ), '[]'::jsonb),
        'total', (SELECT COUNT(*)::integer FROM filtered),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;
    RETURN v_result;
END;
$$;

-- 商品评价统计：平均分、数量、好评数、图片与回复数
CREATE OR REPLACE FUNCTION public.review_stats(p_tenant_id bigint, p_spu_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'spuId', p_spu_id,
        'reviewCount', COUNT(r.id)::integer,
        'goodCount', COUNT(r.id) FILTER (WHERE r.rating >= 4)::integer,
        'avgRating', CASE WHEN COUNT(r.id) > 0 THEN round(AVG(r.rating)::numeric, 2)::text ELSE '0' END,
        'imageCount', (SELECT COUNT(*)::integer FROM cbos.review_image AS i
                       JOIN cbos.product_review AS rr ON rr.id = i.review_id AND rr.tenant_id = i.tenant_id
                       WHERE i.tenant_id = p_tenant_id AND rr.spu_id = p_spu_id AND rr.status = 1),
        'replyCount', (SELECT COUNT(*)::integer FROM cbos.review_reply AS p
                       JOIN cbos.product_review AS rr ON rr.id = p.review_id AND rr.tenant_id = p.tenant_id
                       WHERE p.tenant_id = p_tenant_id AND rr.spu_id = p_spu_id AND rr.status = 1)
    )
    FROM cbos.product_review AS r
    WHERE r.tenant_id = p_tenant_id AND r.spu_id = p_spu_id AND r.status = 1
$$;

-- 公开评价列表：仅已通过评价，不返回顾客标识与订单号
CREATE OR REPLACE FUNCTION public.review_public_list(p_tenant_id bigint, p_spu_id bigint, p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
BEGIN
    RETURN jsonb_build_object('ok', true, 'data', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', r.id, 'rating', r.rating, 'content', r.content,
            'imageFileIds', COALESCE((
                SELECT jsonb_agg(i.file_id ORDER BY i.sort, i.id) FROM cbos.review_image AS i
                WHERE i.tenant_id = r.tenant_id AND i.review_id = r.id
            ), '[]'::jsonb),
            'reply', (
                SELECT jsonb_build_object('content', p.content, 'createdAt',
                    to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
                FROM cbos.review_reply AS p WHERE p.tenant_id = r.tenant_id AND p.review_id = r.id LIMIT 1
            ),
            'createdAt', to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ) ORDER BY r.created_at DESC, r.id DESC)
        FROM (SELECT * FROM cbos.product_review
              WHERE tenant_id = p_tenant_id AND spu_id = p_spu_id AND status = 1
              ORDER BY created_at DESC, id DESC LIMIT v_limit) AS r
    ), '[]'::jsonb));
END;
$$;

DO $$
DECLARE
    fn TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'review_submit(bigint, jsonb)',
        'review_audit(bigint, jsonb)',
        'review_reply_upsert(bigint, jsonb)',
        'review_list(bigint, jsonb)',
        'review_stats(bigint, bigint)',
        'review_public_list(bigint, bigint, integer)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn);
    END LOOP;
END $$;
