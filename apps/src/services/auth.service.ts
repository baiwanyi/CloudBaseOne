/**
 * 认证服务：封装当前用户探测、登录失败上报与角色分配；Bearer 令牌由请求层从 CloudBase Auth SDK 注入。
 * 复用约定：普通接口走统一 request（自动附加 Bearer 与 V4 解包），会话探测用裸 fetch 避免 401 恢复链递归。
 * 关键约束：不缓存令牌与用户；401 视为未登录、5xx/网络异常上抛；失败上报只发送用户名与归一原因，不含密码。
 */
import { API_BASE_URL } from '@apps/cloudbase/config'
import { getAccessToken } from '@apps/cloudbase/token-reader'
import { request } from '@apps/utils'
import { AuthEndpoint, type CurrentUserState, type LoginFailureResult } from '@packages/contracts'
import { RequestStatusError } from '@packages/http'

/** 裸 fetch 超时上限：防止网关挂起时 401 恢复链长期占用单例锁 */
const RECOVERY_TIMEOUT_MS = 5000

/** 收窄当前用户响应：仅 authenticated=true 且含非空 uid、数值 tenantId、字符串数组 permissions 与对象 user */
function isCurrentUserState(value: unknown): value is CurrentUserState {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
    const uid: unknown = Reflect.get(value, 'uid')
    const user: unknown = Reflect.get(value, 'user')
    const permissions: unknown = Reflect.get(value, 'permissions')
    return Reflect.get(value, 'authenticated') === true
        && typeof uid === 'string' && uid.length > 0
        && typeof Reflect.get(value, 'tenantId') === 'number'
        && Array.isArray(permissions) && permissions.every((item) => typeof item === 'string')
        && user !== null && typeof user === 'object' && !Array.isArray(user)
}

/** 用指定令牌探测当前用户：5xx/网络异常上抛，4xx/非 JSON/无效结构返回 null */
async function fetchCurrentUser(token: string): Promise<CurrentUserState | null> {
    const res = await fetch(`${API_BASE_URL}${AuthEndpoint.CURRENT_USER}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: '{}',
        signal: AbortSignal.timeout(RECOVERY_TIMEOUT_MS),
    })
    if (!res.ok) {
        if (res.status >= 500) throw new RequestStatusError(res.status, '会话探测服务暂不可用')
        return null
    }
    if (!res.headers.get('content-type')?.includes('application/json')) return null
    const body: unknown = await res.json()
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return null
    const result: unknown = Reflect.get(body, 'result')
    return isCurrentUserState(result) ? result : null
}

export const authService = {
    /** 当前用户身份与权限：显式令牌优先，否则由请求层附加 SDK Bearer 令牌 */
    currentUser: (sdkAccessToken?: string): Promise<CurrentUserState> =>
        request<CurrentUserState>(AuthEndpoint.CURRENT_USER, {
            method: 'POST',
            ...(sdkAccessToken ? { headers: { Authorization: `Bearer ${sdkAccessToken}` } } : {}),
            body: '{}',
        }),

    /** 登录失败上报：仅记录用户名与归一原因，由服务端写入 PG tenant_userlogin_log */
    reportFailure: (data: { username: string; reason?: string }): Promise<LoginFailureResult> =>
        request<LoginFailureResult>(AuthEndpoint.LOGIN_REPORT, {
            method: 'POST',
            body: JSON.stringify(data),
        }),

    /** 会话探测：读取 SDK 令牌调用 /auth/currentUser，裸 fetch 避免 401 恢复链递归 */
    sessionCheck: async (): Promise<CurrentUserState | null> => {
        const token = await getAccessToken()
        if (token === null) return null
        return fetchCurrentUser(token)
    },
}
