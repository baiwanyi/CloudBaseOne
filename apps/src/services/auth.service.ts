/**
 * 认证服务：封装 CloudBase 换票、会话探测、登录失败上报与退出接口。
 * 复用约定：业务请求统一走 request 工具，会话探测使用原生 fetch 避免拦截器递归。
 * 关键约束：首次登录的 SDK access_token 仅在换票请求中以 Bearer 传递，后端写入 HttpOnly Cookie。
 */
import { API_BASE_URL } from '@apps/cloudbase'
import { request } from '@apps/utils'
import {
    AuthEndpoint,
    type LoginFailureInput,
    type LoginFailureResult,
    type LoginResult,
    type RefreshResult,
    type SessionState,
} from '@packages/contracts'

/** 换票请求体 */
interface CloudbaseLoginBody {
    uid: string
    provider: string
    email?: string
    username?: string
    deviceFingerprint?: string
}

/** 会话探测 V4 响应：成功时 result 携带会话状态 */
interface SessionEnvelope {
    result?: SessionState | null
}

/** 刷新令牌 V4 响应：成功时 result 携带新令牌对 */
interface RefreshEnvelope {
    code?: string
    result?: RefreshResult | null
}

export const authService = {
    /** SDK 访问令牌换业务会话；access_token 只在 Bearer 头出现一次 */
    cloudbaseLogin: (data: CloudbaseLoginBody, sdkAccessToken?: string): Promise<LoginResult> =>
        request<LoginResult>(AuthEndpoint.CLOUDBASE_LOGIN, {
            method: 'POST',
            ...(sdkAccessToken ? { headers: { Authorization: `Bearer ${sdkAccessToken}` } } : {}),
            body: JSON.stringify(data),
        }),

    /** 登录失败上报：触发后端按 IP/账号计数与封禁判定 */
    reportFailure: (data: LoginFailureInput): Promise<LoginFailureResult> =>
        request<LoginFailureResult>(AuthEndpoint.LOGIN_FAILURE, {
            method: 'POST',
            body: JSON.stringify(data),
        }),

    /** 会话探测：裸 fetch 避免 401 时拦截器递归 */
    sessionCheck: async (): Promise<SessionState | null> => {
        const res = await fetch(`${API_BASE_URL}${AuthEndpoint.SESSION}`, {
            method: 'GET',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
        })
        if (!res.ok) return null
        if (!res.headers.get('content-type')?.includes('application/json')) return null
        const body = (await res.json()) as SessionEnvelope
        const state = body.result
        return state !== null && state !== undefined && state.authenticated === true ? state : null
    },

    /** 密码变更后吊销会话：客户端 SDK 改密成功后调用，服务端吊销该用户全部会话 */
    passwordChanged: (): Promise<{ ok: boolean }> =>
        request<{ ok: boolean }>(AuthEndpoint.PASSWORD_CHANGED, { method: 'POST' }),

    /**
     * 刷新令牌：裸 fetch 避免 401 拦截器递归；刷新凭据由 HttpOnly Cookie 自动携带，
     * 成功后服务端下发新会话与刷新 Cookie，调用方写入新 csrfToken/user。令牌无效返回 null。
     */
    refresh: async (): Promise<RefreshResult | null> => {
        const res = await fetch(`${API_BASE_URL}${AuthEndpoint.REFRESH}`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
        })
        if (!res.ok) return null
        if (!res.headers.get('content-type')?.includes('application/json')) return null
        const body = (await res.json()) as RefreshEnvelope
        return body.code === undefined && body.result !== null && body.result !== undefined ? body.result : null
    },

    /** 退出登录：服务端撤销会话并下发过期 Cookie */
    logout: (): Promise<{ ok: boolean }> =>
        request<{ ok: boolean }>(AuthEndpoint.LOGOUT, { method: 'POST' }),
}
