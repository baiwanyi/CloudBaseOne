/**
 * 系统配置会话鉴权：复用 @cloudbaseone/fn-auth，仅注入本函数的配置来源。
 * 复用约定：Cookie 名、会话文档结构、CSRF 算法与 across 函数统一，数据源由共享包构造。
 * 关键约束：会话必须未撤销未过期；CSRF 恒定时间比较；权限查询异常上抛，不静默放行。
 */
import {
    CSRF_HEADER_NAME,
    SESSION_COOKIE_NAME,
    createSessionAuthStore as createStore,
    readSessionCookie,
    resolveSessionIdentity,
    verifyCsrfToken,
    type SessionAuthStore,
    type SessionIdentity,
    type SessionView,
} from '@cloudbaseone/fn-auth'
import { getConfig } from './config'

export { CSRF_HEADER_NAME, SESSION_COOKIE_NAME, readSessionCookie, resolveSessionIdentity, verifyCsrfToken }
export type { SessionAuthStore, SessionIdentity, SessionView }

/** 基于本函数配置构造会话数据源 */
export function createSessionAuthStore(): SessionAuthStore {
    return createStore(() => {
        const config = getConfig()
        return { envId: config.envId, region: config.region, accessKey: config.apiKey }
    })
}
