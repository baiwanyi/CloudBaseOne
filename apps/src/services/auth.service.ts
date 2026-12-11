/**
 * 认证服务：封装 CloudBase 登录换票、会话探测与退出接口。
 * 复用约定：业务请求统一走 request 工具，会话探测使用原生 fetch 避免拦截器递归。
 * 关键约束：首次登录的 SDK access_token 仅在换票请求中以 Bearer 传递，后端写入 HttpOnly Cookie。
 */
import { API_BASE_URL } from '@apps/cloudbase'
import { request } from '@apps/utils'

interface LoginResult {
    sessionId: string
    csrfToken: string
    user: Record<string, unknown>
    permissions: string[]
    registrationStatus: string
}

interface SessionState {
    authenticated: true
    uid: string
    csrfToken: string
    user: Record<string, unknown>
    permissions: string[]
}

export const authService = {
    cloudbaseLogin: (
        data: {
            uid: string
            provider: string
            email?: string
            username?: string
            deviceFingerprint?: string
        },
        sdkAccessToken?: string,
    ): Promise<LoginResult> =>
        request<LoginResult>('/auth/cloudbase/login', {
            method: 'POST',
            ...(sdkAccessToken
                ? { headers: { Authorization: `Bearer ${sdkAccessToken}` } }
                : {}),
            body: JSON.stringify(data),
        }),

    sessionCheck: async (): Promise<SessionState | null> => {
        const res = await fetch(`${API_BASE_URL}/auth/session`, {
            method: 'GET',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
        })
        if (!res.ok) return null
        if (!res.headers.get('content-type')?.includes('application/json')) {
            return null
        }
        const body = (await res.json()) as { data?: SessionState }
        return body.data?.authenticated ? body.data : null
    },

    logout: (): Promise<{ ok: boolean }> =>
        request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
}
