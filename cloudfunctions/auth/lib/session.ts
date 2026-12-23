/**
 * 会话与 CSRF 核心：sid 签发、滑动续期、绝对寿命、Cookie 构造与 CSRF Token 签发/校验。
 * 复用约定：密码学原语复用 runtime/middleware 的 hmacSha256Hex/isEqualDigest，配置由参数注入。
 * 关键约束：Cookie 恒 HttpOnly+Secure；CSRF 按 sid 派生并常量时间比较；续期不得突破 absoluteExpiresAt。
 */
import { hmacSha256Hex, isEqualDigest } from 'cloudfunctionone/runtime/middleware'
import { generateSid, type AuthStore, type SessionDoc } from './store'
import type { AuthFunctionConfig } from './config'

/** HttpOnly Cookie 名 */
export const SESSION_COOKIE_NAME = 'wbo_sid'
/** 刷新令牌 HttpOnly Cookie 名：与会话 Cookie 分离，浏览器随同源请求自动携带 */
export const REFRESH_COOKIE_NAME = 'wbo_refresh'

/** 解析出的会话结果 */
export interface ResolvedSession {
    sid: string
    uid: string
    renewed: boolean
}

/** CSRF Token 校验头名 */
export const CSRF_HEADER_NAME = 'x-csrf-token'

/** 签发 CSRF Token：以会话 id 为消息、密钥来自配置，前端只作请求头用途 */
export function issueCsrfToken(config: AuthFunctionConfig, sid: string): string {
    return hmacSha256Hex(config.csrfSecret, `csrf:${sid}`)
}

/** 常量时间校验 CSRF Token，compare 长度差异由 isEqualDigest 处理 */
export function verifyCsrfToken(config: AuthFunctionConfig, sid: string, token: string): boolean {
    const expected = issueCsrfToken(config, sid)
    return isEqualDigest(expected, token)
}

/** 构造写入 Cookie 的 Set-Cookie 值：secure 恒开，跨站由调用方决定是否 SameSite=None */
export function buildSessionCookie(
    sid: string,
    maxAgeSeconds: number,
    crossSite: boolean,
    expired = false,
): string {
    const parts = [
        `${SESSION_COOKIE_NAME}=${expired ? '' : sid}`,
        'HttpOnly',
        `Max-Age=${expired ? 0 : maxAgeSeconds}`,
        'Path=/',
        `SameSite=${crossSite ? 'None' : 'Strict'}`,
        'Secure',
    ]
    if (expired) parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT')
    return parts.join('; ')
}

/** 按名称从 Cookie 头读取值：仅取第一个匹配项，缺失返回 null */
function readCookieByName(cookieHeader: string | undefined, name: string): string | null {
    if (cookieHeader === undefined || cookieHeader.length === 0) return null
    for (const part of cookieHeader.split(';')) {
        const separator = part.indexOf('=')
        if (separator < 0) continue
        if (part.slice(0, separator).trim() === name) {
            const value = part.slice(separator + 1).trim()
            return value.length > 0 ? value : null
        }
    }
    return null
}

/** 从 Cookie 头解析 wbo_sid */
export function readSessionCookie(cookieHeader: string | undefined): string | null {
    return readCookieByName(cookieHeader, SESSION_COOKIE_NAME)
}

/** 从 Cookie 头解析 wbo_refresh */
export function readRefreshCookie(cookieHeader: string | undefined): string | null {
    return readCookieByName(cookieHeader, REFRESH_COOKIE_NAME)
}

/** 构造刷新令牌 Cookie：与会话 Cookie 同安全属性，过期时清空值并置 Max-Age=0 */
export function buildRefreshCookie(
    token: string,
    maxAgeSeconds: number,
    crossSite: boolean,
    expired = false,
): string {
    return buildSessionCookie(expired ? '' : token, maxAgeSeconds, crossSite, expired)
        .replace(SESSION_COOKIE_NAME, REFRESH_COOKIE_NAME)
}

/** 签发新会话：生成 sid、写入 store，返回会话文档 */
export async function createSession(
    store: AuthStore,
    config: AuthFunctionConfig,
    uid: string,
    provider: string,
    nowMs: number,
    absoluteDeadline?: number,
    passwordChangedAt: number | null = null,
): Promise<SessionDoc> {
    const sid = hmacSha256Hex(config.sessionKey, generateSid())
    const absoluteExpiresAt = absoluteDeadline ?? nowMs + config.absoluteSessionTtlSeconds * 1000
    const doc: SessionDoc = {
        sid,
        uid,
        provider,
        createdAt: nowMs,
        expiresAt: Math.min(nowMs + config.sessionTtlSeconds * 1000, absoluteExpiresAt),
        absoluteExpiresAt,
        lastSeenAt: nowMs,
        revoked: false,
        passwordChangedAt,
    }
    await store.createSession(doc)
    return doc
}

/**
 * 解析会话并按剩余有效期滑动续期：剩余 TTL 低于阈值时重写 expiresAt 并刷新 Cookie。
 * 会话不存在、已撤销、已过期或达到绝对寿命上限返回 null，不改 store。
 */
export async function resolveAndRenew(
    store: AuthStore,
    config: AuthFunctionConfig,
    sid: string,
    nowMs: number,
): Promise<ResolvedSession | null> {
    const doc = await store.getSession(sid)
    if (doc === null || doc.revoked || doc.expiresAt <= nowMs || doc.absoluteExpiresAt <= nowMs) return null
    let isRenewed = false
    let expiresAt = doc.expiresAt
    if (expiresAt - nowMs < config.renewThresholdSeconds * 1000) {
        expiresAt = Math.min(nowMs + config.sessionTtlSeconds * 1000, doc.absoluteExpiresAt)
        await store.touchSession(sid, expiresAt, nowMs)
        isRenewed = true
    }
    return { sid, uid: doc.uid, renewed: isRenewed }
}
