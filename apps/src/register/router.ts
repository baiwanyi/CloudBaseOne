/**
 * 将内置功能路由与扩展注册契约转换为带回鉴权的 React Router 路由器。
 * 复用约定：内置页在 BUILTIN_ROUTES 静态登记，自定义页面由扩展聚合结果提供；受保护页面挂在 AppLayout 下，元素经 DisplayComponent 注入元信息与加载占位。
 * 关键约束：权限 loader 挂在子路由上；登录路由在首屏渲染前预取客户故事，接口失败不阻塞登录；自定义页面 path 不得与内置路由重复；登录路径统一取 ROUTES.LOGIN，避免与顶栏退出跳转不一致。
 */
import { createElement, lazy, type ComponentType } from 'react'
import { createBrowserRouter, type RouteObject } from 'react-router'
import { authLoader, permissionLoader } from '@apps/cloudbase/guards'
import { AppLayout } from '@apps/layouts/AppLayout'
import { DisplayComponent } from '@apps/layouts/DisplayComponent'
import { loginCarouselQueryOptions } from '@apps/pages/Auth/hook/useLoginCarouselQuery'
import LoginPage from '@apps/pages/Auth/LoginPage'
import RegisterPage from '@apps/pages/Auth/RegisterPage'
import Forbidden from '@apps/pages/Errors/Forbidden'
import NotFound from '@apps/pages/Errors/NotFound'
import type { AppRegister, FrontendRoute } from '@apps/types/register'
import { queryClient, ROUTES } from '@apps/utils'
import { Loading } from '@packages/components/Loading'
import { PermissionCode } from '@packages/contracts'

const BUILTIN_ROUTES: readonly FrontendRoute[] = [
    {
        path: '/',
        title: '仪表盘',
        component: () => import('@apps/pages/Dashboard'),
    },
    {
        path: '/posts',
        title: '文章',
        permission: PermissionCode.CONTENT_READ,
        component: () => import('@apps/pages/Content/ContentPage'),
    },
    {
        path: '/pages',
        title: '页面',
        permission: PermissionCode.CONTENT_READ,
        component: () => import('@apps/pages/Content/ContentPage'),
    },
    {
        path: '/sites',
        title: '静态站点',
        permission: PermissionCode.SITE_READ,
        component: () => import('@apps/pages/Sites/SiteListPage'),
    },
    {
        path: '/post/:publicId',
        title: '内容编辑',
        permission: PermissionCode.CONTENT_READ,
        component: () => import('@apps/pages/Content/PostEditorPage'),
    },
    {
        path: '/categories',
        title: '分类管理',
        permission: PermissionCode.CONTENT_READ,
        component: () => import('@apps/pages/Content/TermsPage'),
    },
    {
        path: '/tags',
        title: '标签管理',
        permission: PermissionCode.CONTENT_READ,
        component: () => import('@apps/pages/Content/TermsPage'),
    },
    {
        path: '/type/:postType',
        title: '自定义内容',
        permission: PermissionCode.CONTENT_READ,
        component: () => import('@apps/pages/Content/ContentPage'),
    },
    {
        path: '/sites/:id',
        title: '静态站点详情',
        permission: PermissionCode.SITE_READ,
        component: () => import('@apps/pages/Sites/Detail/SiteDetailPage'),
    },
    {
        path: '/options',
        title: '系统配置',
        permission: PermissionCode.CONFIG_MANAGE,
        component: () => import('@apps/pages/Options/OptionsPage'),
    },
    {
        path: '/logs',
        title: '日志审计',
        permission: PermissionCode.SYSTEM_LOG,
        component: () => import('@apps/pages/Logging/LoggingPage'),
    },
    {
        path: '/monitor',
        title: '网关监控',
        permission: PermissionCode.SYSTEM_LOG,
        component: () => import('@apps/pages/Monitor/GatewayMonitorPage'),
    },
    {
        path: '/snapshots',
        title: '数据快照',
        permission: PermissionCode.SNAPSHOT_MANAGE,
        component: () => import('@apps/pages/Snapshots/SnapshotsPage'),
    },
    {
        path: '/users',
        title: '用户管理',
        permission: PermissionCode.SYSTEM_USER,
        component: () => import('@apps/pages/Users/UsersPage'),
    },
    {
        path: '/roles',
        title: '角色权限',
        permission: PermissionCode.SYSTEM_ROLE,
        component: () => import('@apps/pages/Roles/RolesPage'),
    },
    {
        path: '/uploads',
        title: '文件管理',
        permission: PermissionCode.FILE_MANAGE,
        component: () => import('@apps/pages/Uploads/FilesPage'),
    },
]

function toRouteObject(route: FrontendRoute): RouteObject {
    const isIndex = route.path === '/'
    const component = lazy(
        route.component as () => Promise<{ default: ComponentType<unknown> }>,
    )
    return {
        ...(isIndex ? { index: true } : { path: route.path.replace(/^\//, '') }),
        element: createElement(DisplayComponent, {
            title: route.title,
            component,
        }),
        ...(route.permission
            ? { loader: permissionLoader(route.permission) }
            : {}),
    }
}

/** 登录页预取：首屏渲染前载入客户故事，使右侧轮播与页面同步出现；公开接口失败不阻塞登录 */
export async function loginCarouselLoader(): Promise<null> {
    try {
        await queryClient.fetchQuery({ ...loginCarouselQueryOptions, retry: false })
    } catch (error) {
        console.info('登录页客户故事预取失败', error)
    }
    return null
}

export function buildAppRouter(
    register: AppRegister,
): ReturnType<typeof createBrowserRouter> {
    const children: RouteObject[] = [
        ...BUILTIN_ROUTES.map(toRouteObject),
        ...register.frontend.routes.map(toRouteObject),
    ]

    const anonymousRoutes = (register.frontend.anonymousRoutes ?? []).map(toRouteObject)

    return createBrowserRouter([
        {
            path: ROUTES.LOGIN,
            element: createElement(LoginPage),
            loader: loginCarouselLoader,
            HydrateFallback: () => createElement(Loading),
        },
        { path: ROUTES.REGISTER, element: createElement(RegisterPage) },
        ...anonymousRoutes,
        {
            path: '/',
            element: createElement(AppLayout),
            loader: authLoader,
            HydrateFallback: () => createElement(Loading),
            children,
        },
        { path: '/403', element: createElement(Forbidden) },
        { path: '*', element: createElement(NotFound) },
    ])
}
