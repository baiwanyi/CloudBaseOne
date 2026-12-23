/**
 * 将应用注册契约转换为带回鉴权的 React Router 路由器。
 * 复用约定：受保护页面挂在 AppLayout 下，页面元素经 DisplayComponent 注入元信息与加载占位。
 * 关键约束：权限 loader 挂在子路由上；登录路径统一取 ROUTES.LOGIN，避免与顶栏退出跳转不一致。
 */
import { createElement, lazy, type ComponentType } from 'react'
import { createBrowserRouter, type RouteObject } from 'react-router'
import { authLoader, permissionLoader } from '@apps/auth/guards'
import { AppLayout } from '@apps/layouts/AppLayout'
import { DisplayComponent } from '@apps/layouts/DisplayComponent'
import LoginPage from '@apps/pages/Auth/Login'
import RegisterPage from '@apps/pages/Auth/Register'
import Forbidden from '@apps/pages/Errors/Forbidden'
import NotFound from '@apps/pages/Errors/NotFound'
import type { AppRegister } from '@apps/types/register'
import { ROUTES } from '@apps/utils'
import { Loading } from '@packages/components/Loading'

export function buildAppRouter(
    register: AppRegister,
): ReturnType<typeof createBrowserRouter> {
    const children: RouteObject[] = register.frontend.routes.map((route) => {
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
    })

    return createBrowserRouter([
        { path: ROUTES.LOGIN, element: createElement(LoginPage) },
        { path: ROUTES.REGISTER, element: createElement(RegisterPage) },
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
