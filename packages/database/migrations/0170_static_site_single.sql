-- ============================================================================
-- 0170_static_site_single：静态站点收敛为单站点
-- 背景：多站点模型收敛为每租户唯一静态站点（slug=main），/site 单页管理；
--       站点由首次访问 current 端点自动创建，不再提供列表/创建/删除端点。
-- 处理：清空站点域存量数据（模板、生成、页面清单与内容关联随外键级联清空）；
--       增加 active 站点租户唯一索引；RPC 移除 site_list/site_delete，
--       site_get 改为按租户读取唯一站点；后台菜单 /sites 更新为 /site。
-- 安全：仅清站点域自有表，不触碰对象存储与文章权威数据 cbos.posts；
-- 可重复执行：函数为 CREATE OR REPLACE，索引与菜单更新幂等。
-- ============================================================================

TRUNCATE TABLE cbos.static_sites CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_static_sites_tenant_active
    ON cbos.static_sites (tenant_id)
    WHERE status = 'active';

DROP FUNCTION IF EXISTS public.site_list(bigint);
DROP FUNCTION IF EXISTS public.site_delete(bigint, bigint, text);
DROP FUNCTION IF EXISTS public.site_get(bigint, bigint, text);

CREATE OR REPLACE FUNCTION public.site_get(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT jsonb_build_object(
        'id', s.id, 'slug', s.slug, 'name', s.name, 'description', s.description,
        'status', s.status, 'bucket', s.bucket, 'privateBucket', s.private_bucket,
        'domain', s.domain, 'domainStatus', s.domain_status, 'cdnDomain', s.cdn_domain,
        'settings', s.settings, 'activeTemplateId', s.active_template_id,
        'currentBuildId', s.current_build_id,
        'createdAt', to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )
    FROM cbos.static_sites AS s
    WHERE s.tenant_id = p_tenant_id AND s.status = 'active'
    LIMIT 1
$$;

UPDATE cbos.posts
SET slug = '/site', updated_at = NOW()
WHERE post_type = 'menu' AND slug = '/sites';
