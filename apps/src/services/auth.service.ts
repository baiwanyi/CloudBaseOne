/**
 * 认证服务：封装 CloudBase 换票、会话探测、登录失败上报与退出接口。
 * 复用约定：业务请求统一走 request 工具，会话探测与刷新使用原生 fetch 避免拦截器递归。
 * 关键约束：首次登录的 SDK access_token 仅在换票请求中以 Bearer 传递，后端写入 HttpOnly Cookie；裸 fetch 均设置超时。
 */
import { API_BASE_URL } from '@apps/cloudbase/config'
import { request } from '@apps/utils'
import {
    AuthEndpoint,
    type LoginFailureInput,
    type LoginFailureResult,
    type LoginResult,
    type RefreshResult,
    type SessionState,
} from '@packages/contracts'
import { RequestStatusError } from '@packages/http'

/** 裸 fetch 超时上限：防止网关挂起时 401 恢复链长期占用单例锁 */
const RECOVERY_TIMEOUT_MS = 5000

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

/** 裸 fetch 读取恢复链路 JSON：5xx 与网络异常抛出，4xx、非 JSON、非对象响应返回 null */
async function fetchRecoveryJson(path: string, method: 'GET' | 'POST', unavailableMessage: string): Promise<unknown> {
    const res = await fetch(`${API_BASE_URL}${path}`, {
        method,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(RECOVERY_TIMEOUT_MS),
    })
    if (!res.ok) {
        if (res.status >= 500) throw new RequestStatusError(res.status, unavailableMessage)
        return null
    }
    if (!res.headers.get('content-type')?.includes('application/json')) return null
    const body: unknown = await res.json()
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return null
    return body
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

    /** 会话探测：裸 fetch 避免 401 时拦截器递归；5xx/网络异常抛出，不视为未登录 */
    sessionCheck: async (): Promise<SessionState | null> => {
        const body = (await fetchRecoveryJson(
            AuthEndpoint.SESSION,
            'GET',
            '会话探测服务暂不可用',
        )) as SessionEnvelope | null
        const state = body?.result
        return state?.authenticated === true ? state : null
    },

    /** 密码变更后吊销会话：携带 SDK 访问令牌以证明改密真实性 */
    passwordChanged: (sdkAccessToken?: string): Promise<{ ok: boolean }> =>
        request<{ ok: boolean }>(AuthEndpoint.PASSWORD_CHANGED, {
            method: 'POST',
            ...(sdkAccessToken ? { headers: { Authorization: `Bearer ${sdkAccessToken}` } } : {}),
        }),

    /**
     * 刷新令牌：裸 fetch 避免 401 拦截器递归；刷新凭据由 HttpOnly Cookie 自动携带，
     * 成功后服务端下发新会话与刷新 Cookie，调用方写入新 csrfToken/user。业务拒绝返回 null，
     * 网络/超时/5xx 抛出异常供调用方与未登录态区分。
     */
    refresh: async (): Promise<RefreshResult | null> => {
        const body = (await fetchRecoveryJson(
            AuthEndpoint.REFRESH,
            'POST',
            '会话刷新服务暂不可用',
        )) as RefreshEnvelope | null
        if (body === null || body.code !== undefined) return null
        return body.result ?? null
    },

    /** 分配用户角色：服务端校验 user:manage 权限并禁止修改当前登录账号自身角色 */
    assignRole: (uid: string, role: string): Promise<{ uid: string; role: string }> =>
        request<{ uid: string; role: string }>(AuthEndpoint.ROLE_UPDATE, {
            method: 'POST',
            body: JSON.stringify({ uid, role }),
        }),

    /** 退出登录：服务端撤销会话并下发过期 Cookie */
    logout: (): Promise<{ ok: boolean }> =>
        request<{ ok: boolean }>(AuthEndpoint.LOGOUT, { method: 'POST' }),

    /** 恢复失败时同步撤销服务端会话：跳过 401 恢复链避免自等待 */
    logoutSilently: (): Promise<{ ok: boolean }> =>
        request<{ ok: boolean }>(AuthEndpoint.LOGOUT, {
            method: 'POST',
            isRecoverySkipped: true,
            timeout: RECOVERY_TIMEOUT_MS,
        }),
}
