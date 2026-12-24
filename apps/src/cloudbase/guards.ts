/**
 * 路由守卫与判定逻辑：按服务端会话探测结果与本地权限键决定放行、登录重定向或越权。
 * 复用约定：会话缓存读写在 session.ts，服务端探测复用 authService.sessionCheck，纯判定函数与本模块同置便于测试。
 * 关键约束：登录态权威为服务端 HttpOnly Cookie；前端权限仅作辅助拦截；5xx/网络异常不误判为未登录；未认证优先于权限判定。
 */
'use client'

import { redirect, type LoaderFunctionArgs } from 'react-router'
import { authService } from '@apps/services'
import { ROUTES, setCsrfToken } from '@apps/utils'
import type { SessionState } from '@packages/contracts'
import { clearAuth, getUserInfo, getPermissionKeys, setUserInfo } from './session'

/** 守卫判定结果 */
export type GuardDecision = 'allow' | 'login' | 'forbidden'

/** 根据权限键判断是否有权访问：精确匹配权限码 */
export function hasPermission(permissionKeys: readonly string[], required: string): boolean {
    return permissionKeys.includes(required)
}

/** 判定守卫结果：先认证后授权，未认证一律 login */
export function decideGuard(isAuthenticated: boolean, permissionKeys: readonly string[], required: string | null): GuardDecision {
    if (!isAuthenticated) return 'login'
    if (required === null || required.length === 0) return 'allow'
    return hasPermission(permissionKeys, required) ? 'allow' : 'forbidden'
}

/** 会话恢复在途请求：父子路由并发时合并为同一次探测 */
let inflightRestore: Promise<SessionState | null> | null = null

/** 构造当前路径的站内重定向目标，仅保留路径与查询串 */
function redirectTarget(args: LoaderFunctionArgs): string {
    const url = new URL(args.request.url)
    return `${url.pathname}${url.search}`
}

/** 未认证时抛登录重定向响应 */
function toLogin(args: LoaderFunctionArgs): never {
    const target = encodeURIComponent(redirectTarget(args))
    throw redirect(`${ROUTES.LOGIN}?redirect_to=${target}`)
}

/** 凭 HttpOnly Cookie 探测并重建本地会话；并发调用共享同一次请求 */
function restoreSessionOnce(): Promise<SessionState | null> {
    if (inflightRestore === null) {
        inflightRestore = authService.sessionCheck().finally(() => {
            inflightRestore = null
        })
    }
    return inflightRestore
}

/** 应用探测结果：有效会话重建本地缓存，未认证则清理缓存并跳登录页 */
async function applyRestoredSession(args: LoaderFunctionArgs): Promise<null> {
    const state = await restoreSessionOnce()
    if (state === null) {
        clearAuth()
        toLogin(args)
    }
    if (state.csrfToken.length > 0) setCsrfToken(state.csrfToken)
    setUserInfo({ ...state.user, permissions: state.permissions })
    return null
}

/** 校验本地权限键；未认证跳登录页，越权跳 403 */
function assertPermission(required: string, args: LoaderFunctionArgs): null {
    const uid = getUserInfo()?.uid ?? ''
    const decision = decideGuard(uid.length > 0, getPermissionKeys(), required)
    if (decision === 'login') toLogin(args)
    if (decision === 'forbidden') throw redirect('/403')
    return null
}

/** 受保护路由 loader：本地已有会话即放行，缺失时凭 Cookie 探测恢复 */
export async function authLoader(args: LoaderFunctionArgs): Promise<null> {
    if ((getUserInfo()?.uid ?? '').length > 0) return null
    return applyRestoredSession(args)
}

/** 权限路由 loader：本地已有会话时同步判定，缓存缺失时等待同一次恢复探测 */
export function permissionLoader(required: string): (args: LoaderFunctionArgs) => null | Promise<null> {
    return (args): null | Promise<null> => {
        if ((getUserInfo()?.uid ?? '').length === 0) {
            return applyRestoredSession(args).then(() => assertPermission(required, args))
        }
        return assertPermission(required, args)
    }
}
