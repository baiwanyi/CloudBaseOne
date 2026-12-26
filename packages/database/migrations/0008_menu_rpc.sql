-- ============================================================================
-- 0008_menu_rpc：菜单项以 cbos.posts(post_type='menu') 为单一数据源。
--
-- 说明：菜单路径存 posts.slug，展示字段存 postmeta；后台可读写，公开面仅返回已发布公开项。
-- 安全：全部 SECURITY DEFINER、撤销 PUBLIC、仅授 service_role；租户条件由入参强制约束。
-- 幂等：CREATE OR REPLACE 与 postmeta 冲突更新均可重复执行。
-- ============================================================================

-- 菜单字段透视：把 postmeta 键值转为菜单列，非法排序值按 0 处理
CREATE OR REPLACE FUNCTION public._menu_rows(p_tenant_id bigint, p_published_only boolean)
RETURNS TABLE (
    id bigint,
    title text,
    path text,
    permission text,
    icon text,
    group_key text,
    group_title text,
    group_order integer,
    menu_order integer,
    parent_id bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT
        p.id,
        p.title,
        p.slug,
        COALESCE(MAX(CASE WHEN m.meta_key = 'permission' THEN m.meta_value END), '') AS permission,
        COALESCE(MAX(CASE WHEN m.meta_key = 'icon' THEN m.meta_value END), '') AS icon,
        COALESCE(MAX(CASE WHEN m.meta_key = 'groupKey' THEN m.meta_value END), 'default') AS group_key,
        COALESCE(MAX(CASE WHEN m.meta_key = 'groupTitle' THEN m.meta_value END), '常用') AS group_title,
        CASE
            WHEN MAX(CASE WHEN m.meta_key = 'groupOrder' THEN m.meta_value END) ~ '^-?[0-9]+$'
            THEN MAX(CASE WHEN m.meta_key = 'groupOrder' THEN m.meta_value END)::integer
            ELSE 0
        END AS group_order,
        CASE
            WHEN MAX(CASE WHEN m.meta_key = 'order' THEN m.meta_value END) ~ '^-?[0-9]+$'
            THEN MAX(CASE WHEN m.meta_key = 'order' THEN m.meta_value END)::integer
            ELSE 0
        END AS menu_order,
        p.parent_id
    FROM cbos.posts AS p
    LEFT JOIN cbos.postmeta AS m
        ON m.tenant_id = p.tenant_id AND m.post_id = p.id
    WHERE p.tenant_id = p_tenant_id
      AND p.post_type = 'menu'
      AND (NOT p_published_only OR (p.status = 'published' AND p.visibility = 'public'))
    GROUP BY p.id, p.title, p.slug, p.parent_id
$$;

-- 公开菜单：仅返回已发布且公开可见的菜单项
CREATE OR REPLACE FUNCTION public.content_menu_public_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY group_order, menu_order, title), '[]'::jsonb)
    FROM (
        SELECT jsonb_build_object(
            'id', id,
            'title', title,
            'path', path,
            'permission', permission,
            'icon', icon,
            'groupKey', group_key,
            'groupTitle', group_title,
            'groupOrder', group_order,
            'order', menu_order,
            'parentId', parent_id
        ) AS item,
        group_order,
        menu_order,
        title
        FROM public._menu_rows(p_tenant_id, true)
    ) AS listed
$$;

-- 管理菜单：返回全部菜单项，供后台排序、改名与权限维护
CREATE OR REPLACE FUNCTION public.content_menu_admin_list(p_tenant_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    SELECT COALESCE(jsonb_agg(item ORDER BY group_order, menu_order, title), '[]'::jsonb)
    FROM (
        SELECT jsonb_build_object(
            'id', id,
            'title', title,
            'path', path,
            'permission', permission,
            'icon', icon,
            'groupKey', group_key,
            'groupTitle', group_title,
            'groupOrder', group_order,
            'order', menu_order,
            'parentId', parent_id
        ) AS item,
        group_order,
        menu_order,
        title
        FROM public._menu_rows(p_tenant_id, false)
    ) AS listed
$$;

-- 菜单写入：新建或更新菜单主体，并同步全部展示元数据
CREATE OR REPLACE FUNCTION public.content_menu_upsert(
    p_tenant_id bigint,
    p_menu_id bigint,
    p_path text,
    p_title text,
    p_permission text,
    p_icon text,
    p_group_key text,
    p_group_title text,
    p_group_order integer,
    p_menu_order integer,
    p_parent_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
DECLARE
    v_id bigint;
BEGIN
    IF p_menu_id > 0 THEN
        UPDATE cbos.posts AS p
        SET slug = p_path,
            title = p_title,
            parent_id = p_parent_id,
            status = 'published',
            visibility = 'public',
            published_at = COALESCE(p.published_at, NOW()),
            updated_at = NOW()
        WHERE p.tenant_id = p_tenant_id AND p.id = p_menu_id AND p.post_type = 'menu'
        RETURNING p.id INTO v_id;
    ELSE
        INSERT INTO cbos.posts (
            tenant_id, post_type, slug, title, status, visibility, parent_id, published_at
        )
        VALUES (
            p_tenant_id, 'menu', p_path, p_title, 'published', 'public', p_parent_id, NOW()
        )
        RETURNING id INTO v_id;
    END IF;

    IF v_id IS NULL THEN
        RETURN 'null'::jsonb;
    END IF;

    INSERT INTO cbos.postmeta (tenant_id, post_id, meta_key, meta_value)
    VALUES
        (p_tenant_id, v_id, 'permission', COALESCE(p_permission, '')),
        (p_tenant_id, v_id, 'icon', COALESCE(p_icon, '')),
        (p_tenant_id, v_id, 'groupKey', p_group_key),
        (p_tenant_id, v_id, 'groupTitle', p_group_title),
        (p_tenant_id, v_id, 'groupOrder', p_group_order::text),
        (p_tenant_id, v_id, 'order', p_menu_order::text)
    ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE
        SET meta_value = EXCLUDED.meta_value;

    RETURN jsonb_build_object('id', v_id);
END $$;

-- 菜单删除：级联清理 postmeta
CREATE OR REPLACE FUNCTION public.content_menu_delete(p_tenant_id bigint, p_menu_id bigint)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, cbos
AS $$
    WITH removed AS (
        DELETE FROM cbos.posts
        WHERE tenant_id = p_tenant_id AND id = p_menu_id AND post_type = 'menu'
        RETURNING id
    )
    SELECT jsonb_build_object('id', id) FROM removed
$$;

REVOKE ALL ON FUNCTION public._menu_rows(bigint, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_public_list(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_admin_list(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_upsert(bigint, bigint, text, text, text, text, text, text, integer, integer, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.content_menu_delete(bigint, bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public._menu_rows(bigint, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_public_list(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_admin_list(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_upsert(bigint, bigint, text, text, text, text, text, text, integer, integer, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.content_menu_delete(bigint, bigint) TO service_role;
