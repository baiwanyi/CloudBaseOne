/**
 * 路由守卫：受保护路由要求有效会话，权限路由要求对应权限码。
 * 复用约定：判定逻辑在 guards.logic，会话探测统一走 authService.sessionCheck。
 * 关键约束：未登录跳登录页并带站内 redirect_to；无权限跳 403；探测返回未认证按未登录处理；
 * 5xx/网络异常由 sessionCheck 抛出，不误判为未登录。
 */
import { redirect, type LoaderFunctionArgs } from 'react-router'
import { getPermissionKeys, setUserInfo } from '@apps/auth/session'
import { authService } from '@apps/services'
import { ROUTES, setCsrfToken } from '@apps/utils'
import { decideGuard } from './guards.logic'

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

/** 会话探测：成功写入会话缓存并返回 uid，失败返回空串 */
async function probeSession(): Promise<string> {
    const state = await authService.sessionCheck()
    if (state === null) return ''
    if (state.csrfToken.length > 0) setCsrfToken(state.csrfToken)
    setUserInfo({ ...state.user, permissions: state.permissions })
    return state.uid
}

/** 合并父/子路由并发探测，避免重复请求 /auth/session 与并发续期 */
let inflightProbe: Promise<string> | null = null

function probeSessionOnce(): Promise<string> {
    if (inflightProbe === null) {
        inflightProbe = probeSession().finally(() => {
            inflightProbe = null
        })
    }
    return inflightProbe
}

/** 受保护路由 loader：未认证跳登录页 */
export async function authLoader(args: LoaderFunctionArgs): Promise<null> {
    const uid = await probeSessionOnce()
    if (decideGuard(uid.length > 0, [], null) === 'login') toLogin(args)
    return null
}

/** 权限路由 loader：无对应权限跳 403 */
export function permissionLoader(required: string): (args: LoaderFunctionArgs) => Promise<null> {
    return async (args): Promise<null> => {
        const uid = await probeSessionOnce()
        const decision = decideGuard(uid.length > 0, getPermissionKeys(), required)
        if (decision === 'login') toLogin(args)
        if (decision === 'forbidden') throw redirect('/403')
        return null
    }
}
