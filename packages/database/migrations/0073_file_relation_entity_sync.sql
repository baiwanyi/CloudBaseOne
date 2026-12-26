-- ============================================================================
-- 0026_file_relation_entity_sync：商品、分类、品牌与 SKU 图片变更时同步 file_relation 引用
-- 复用约定：业务表写入后由触发器提取图片 URL 并调用 public.file_relation_sync 按字段同步引用。
-- 安全：SECURITY DEFINER + 固定 search_path；辅助与触发器函数撤销 PUBLIC 仅授 service_role。
-- 幂等：CREATE OR REPLACE / DROP TRIGGER IF EXISTS；空图集时清空该实体字段旧引用。
-- ============================================================================

-- 提取富文本中的图片 URL（Markdown 图片与 HTML img src），去重并限制 200 条
CREATE OR REPLACE FUNCTION public._file_urls_from_text(p_text text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
    SELECT COALESCE(array_agg(DISTINCT limited.url), ARRAY[]::text[])
    FROM (
        SELECT matched.url
        FROM (
            SELECT m[1]::text AS url
            FROM regexp_matches(
                COALESCE(p_text, ''),
                $regex$(?:src\s*=\s*["']|!\[[^\]]*\]\()\s*(https?://[^\s"'<>)]+)$regex$,
                'gi'
            ) AS m
        ) AS matched
        WHERE matched.url <> '' AND length(matched.url) <= 1024
        LIMIT 200
    ) AS limited
$$;

-- 提取商品图集 JSONB 数组中的 http/https URL，去重并限制 200 条
CREATE OR REPLACE FUNCTION public._file_urls_from_images(p_images jsonb)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
    SELECT COALESCE(array_agg(DISTINCT limited.url), ARRAY[]::text[])
    FROM (
        SELECT LEFT(btrim(item.value), 1024) AS url
        FROM jsonb_array_elements_text(
            CASE WHEN jsonb_typeof(p_images) = 'array' THEN p_images ELSE '[]'::jsonb END
        ) AS item(value)
        WHERE btrim(item.value) ~ '^https?://\S+$'
        LIMIT 200
    ) AS limited
$$;

CREATE OR REPLACE FUNCTION public.sync_product_file_relations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_cover_urls text[];
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM public.file_relation_sync(OLD.tenant_id, 'spu', OLD.id, 'cover', ARRAY[]::text[]);
        PERFORM public.file_relation_sync(OLD.tenant_id, 'spu', OLD.id, 'images', ARRAY[]::text[]);
        PERFORM public.file_relation_sync(OLD.tenant_id, 'spu', OLD.id, 'details', ARRAY[]::text[]);
        RETURN OLD;
    END IF;
    IF NEW.cover IS NULL OR NEW.cover = '' THEN
        v_cover_urls := ARRAY[]::text[];
    ELSE
        v_cover_urls := ARRAY[NEW.cover];
    END IF;
    PERFORM public.file_relation_sync(NEW.tenant_id, 'spu', NEW.id, 'cover', v_cover_urls);
    PERFORM public.file_relation_sync(NEW.tenant_id, 'spu', NEW.id, 'images', public._file_urls_from_images(NEW.images));
    PERFORM public.file_relation_sync(NEW.tenant_id, 'spu', NEW.id, 'details', public._file_urls_from_text(NEW.details));
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_product_category_file_relations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_urls text[];
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM public.file_relation_sync(OLD.tenant_id, 'product_category', OLD.id, 'image', ARRAY[]::text[]);
        RETURN OLD;
    END IF;
    IF NEW.image IS NULL OR NEW.image = '' THEN
        v_urls := ARRAY[]::text[];
    ELSE
        v_urls := ARRAY[NEW.image];
    END IF;
    PERFORM public.file_relation_sync(NEW.tenant_id, 'product_category', NEW.id, 'image', v_urls);
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_product_brand_file_relations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_urls text[];
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM public.file_relation_sync(OLD.tenant_id, 'product_brand', OLD.id, 'image', ARRAY[]::text[]);
        RETURN OLD;
    END IF;
    IF NEW.image IS NULL OR NEW.image = '' THEN
        v_urls := ARRAY[]::text[];
    ELSE
        v_urls := ARRAY[NEW.image];
    END IF;
    PERFORM public.file_relation_sync(NEW.tenant_id, 'product_brand', NEW.id, 'image', v_urls);
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_product_sku_file_relations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_urls text[];
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM public.file_relation_sync(OLD.tenant_id, 'product_sku', OLD.id, 'image', ARRAY[]::text[]);
        RETURN OLD;
    END IF;
    IF NEW.image IS NULL OR NEW.image = '' THEN
        v_urls := ARRAY[]::text[];
    ELSE
        v_urls := ARRAY[NEW.image];
    END IF;
    PERFORM public.file_relation_sync(NEW.tenant_id, 'product_sku', NEW.id, 'image', v_urls);
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_product_file_relations ON cbos.products;
CREATE TRIGGER trg_product_file_relations
AFTER INSERT OR UPDATE OR DELETE ON cbos.products
FOR EACH ROW EXECUTE FUNCTION public.sync_product_file_relations();

DROP TRIGGER IF EXISTS trg_product_category_file_relations ON cbos.product_categories;
CREATE TRIGGER trg_product_category_file_relations
AFTER INSERT OR UPDATE OR DELETE ON cbos.product_categories
FOR EACH ROW EXECUTE FUNCTION public.sync_product_category_file_relations();

DROP TRIGGER IF EXISTS trg_product_brand_file_relations ON cbos.product_brands;
CREATE TRIGGER trg_product_brand_file_relations
AFTER INSERT OR UPDATE OR DELETE ON cbos.product_brands
FOR EACH ROW EXECUTE FUNCTION public.sync_product_brand_file_relations();

DROP TRIGGER IF EXISTS trg_product_sku_file_relations ON cbos.product_skus;
CREATE TRIGGER trg_product_sku_file_relations
AFTER INSERT OR UPDATE OR DELETE ON cbos.product_skus
FOR EACH ROW EXECUTE FUNCTION public.sync_product_sku_file_relations();

-- 权限授权：撤销 PUBLIC，仅 service_role 可显式调用
REVOKE ALL ON FUNCTION public._file_urls_from_text(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._file_urls_from_images(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_product_file_relations() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_product_category_file_relations() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_product_brand_file_relations() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_product_sku_file_relations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._file_urls_from_text(text) TO service_role;
GRANT EXECUTE ON FUNCTION public._file_urls_from_images(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_product_file_relations() TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_product_category_file_relations() TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_product_brand_file_relations() TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_product_sku_file_relations() TO service_role;
