/**
 * 将应用注册契约转换为带回鉴权的 React Router 路由器。
 * 复用约定：受保护页面挂在 AppLayout 下，登录与错误页独立于布局。
 * 关键约束：权限 loader 挂在子路由上，父级会话 loader 先执行以填充权限缓存。
 */
import { createElement } from 'react'
import { createBrowserRouter, type RouteObject } from 'react-router'
import { authLoader, permissionLoader } from '@apps/auth/guards'
import { AppLayout } from '@apps/layouts/AppLayout'
import LoginPage from '@apps/pages/Auth/Login'
import Forbidden from '@apps/pages/Errors/Forbidden'
import NotFound from '@apps/pages/Errors/NotFound'
import type { AppRegister } from '@apps/types/register'

export function buildAppRouter(
    register: AppRegister,
): ReturnType<typeof createBrowserRouter> {
    const children: RouteObject[] = register.frontend.routes.map((route) => {
        const isIndex = route.path === '/'
        return {
            ...(isIndex ? { index: true } : { path: route.path.replace(/^\//, '') }),
            lazy: async () => {
                const module = await route.component()
                return { Component: module.default }
            },
            ...(route.permission
                ? { loader: permissionLoader(route.permission) }
                : {}),
        }
    })

    return createBrowserRouter([
        { path: '/login', element: createElement(LoginPage) },
        {
            path: '/',
            element: createElement(AppLayout),
            loader: authLoader,
            children,
        },
        { path: '/403', element: createElement(Forbidden) },
        { path: '*', element: createElement(NotFound) },
    ])
}
