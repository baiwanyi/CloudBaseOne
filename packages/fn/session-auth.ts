/**
 * 云函数会话鉴权：读取 auth 云函数签发的 wbo_sid 会话，校验 CSRF 并经 RPC 加载权限码。
 * 复用约定：Cookie 名、会话文档结构与 CSRF 算法为跨函数统一约定；SDK 实例复用 config 的 createLazyApp，
 * 数据源由调用方注入，测试可替换。
 * 关键约束：会话必须未撤销未过期；CSRF 恒定时间比较；权限查询异常上抛，不静默放行。
 */
import { hmacSha256Hex, isEqualDigest, isRecord } from 'cloudfunctionone/runtime/middleware'
import { RdbService } from 'cloudsdkone'
import { createLazyApp, type CloudBaseAppConfig } from './config'

/** HttpOnly 会话 Cookie 名，需与 auth 云函数一致 */
export const SESSION_COOKIE_NAME = 'wbo_sid'

/** CSRF 请求头名 */
export const CSRF_HEADER_NAME = 'x-csrf-token'

/** 会话视图：鉴权所需的最小字段 */
export interface SessionView {
    readonly uid: string
    readonly expiresAt: number
    readonly absoluteExpiresAt: number
    readonly revoked: boolean
}

/** 会话数据源：由文档库适配，测试可注入内存实现 */
export interface SessionAuthStore {
    readonly getSession: (sid: string) => Promise<SessionView | null>
    readonly readPermissions: (uid: string) => Promise<string[]>
}

/** 鉴权结果：会话 uid 与其权限码集合 */
export interface SessionIdentity {
    readonly uid: string
    readonly sid: string
    readonly permissions: readonly string[]
}

/** 从 Cookie 头解析 wbo_sid：仅取第一个匹配项 */
export function readSessionCookie(cookieHeader: string | undefined): string | null {
    if (cookieHeader === undefined || cookieHeader.length === 0) return null
    for (const part of cookieHeader.split(';')) {
        const separator = part.indexOf('=')
        if (separator < 0) continue
        if (part.slice(0, separator).trim() === SESSION_COOKIE_NAME) {
            const value = part.slice(separator + 1).trim()
            return value.length > 0 ? value : null
        }
    }
    return null
}

/** 按 sid 派生并恒定时间校验 CSRF Token，算法与 auth 云函数一致 */
export function verifyCsrfToken(csrfSecret: string, sid: string, token: string): boolean {
    const expected = hmacSha256Hex(csrfSecret, `csrf:${sid}`)
    return isEqualDigest(expected, token)
}

/**
 * 解析会话身份：Cookie 缺失、会话过期/撤销、CSRF 不匹配均返回 null。
 * 权限查询异常上抛，由入口归一为 500，不降级放行。
 */
export async function resolveSessionIdentity(
    store: SessionAuthStore,
    csrfSecret: string,
    cookieHeader: string | undefined,
    csrfToken: string | undefined,
    nowMs: number,
): Promise<SessionIdentity | null> {
    const sid = readSessionCookie(cookieHeader)
    if (sid === null) return null
    if (csrfToken === undefined || csrfToken.length === 0) return null
    if (!verifyCsrfToken(csrfSecret, sid, csrfToken)) return null
    const session = await store.getSession(sid)
    if (session === null || session.revoked || session.expiresAt <= nowMs || session.absoluteExpiresAt <= nowMs) return null
    const permissions = await store.readPermissions(session.uid)
    return { uid: session.uid, sid, permissions }
}

/** 收窄字符串数组 */
function toStringArray(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/** 判定文档不存在错误：生产环境 CloudBaseSdkError 会泛化 message，须同时识别顶层与 data.code */
export function isNotFoundError(error: unknown): boolean {
    const code = typeof error === 'object' && error !== null ? Reflect.get(error, 'code') : undefined
    const data = typeof error === 'object' && error !== null ? Reflect.get(error, 'data') : undefined
    const dataCode = typeof data === 'object' && data !== null ? Reflect.get(data, 'code') : undefined
    const codeText = [code, dataCode].filter((item): item is string => typeof item === 'string')
        .join(' ').toUpperCase()
    const message = error instanceof Error ? `${error.name} ${error.message}`.toUpperCase() : ''
    return codeText.includes('DOCUMENT_NOT_FOUND') || codeText.includes('NOT_FOUND')
        || codeText.includes('DOCUMENT_NOT_EXIST') || codeText.includes('COLLECTION_NOT_EXIST')
        || message.includes('NOT FOUND') || message.includes('NOT_FOUND') || message.includes('DOCUMENT_NOT_EXIST')
}

const SESSION_COLLECTION = 'auth_sessions'
const ROLE_ADMIN = 'admin'
const ROLE_DEFAULT = 'user'

/** 基于 CloudBase 文档库与 PG RPC 构造会话数据源 */
export function createSessionAuthStore(config: () => CloudBaseAppConfig): SessionAuthStore {
    const lazy = createLazyApp(config)
    let rdb: RdbService | null = null
    const callRpc = async (fn: string, args: Record<string, unknown> = {}): Promise<unknown> => {
        if (rdb === null) rdb = new RdbService(lazy.getApp())
        const response = await rdb.rpc(fn, args)
        if (response.error !== null) {
            throw new Error(response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`)
        }
        return response.data
    }
    const getSession = async (sid: string): Promise<SessionView | null> => {
        try {
            const result = await lazy.getDatabase().collection(SESSION_COLLECTION).doc(sid).get()
            const raw = result.data[0]
            if (!isRecord(raw)) return null
            const uid = typeof raw['uid'] === 'string' ? raw['uid'] : ''
            if (uid.length === 0) return null
            return {
                uid,
                expiresAt: typeof raw['expiresAt'] === 'number' && Number.isFinite(raw['expiresAt']) ? raw['expiresAt'] : 0,
                absoluteExpiresAt: typeof raw['absoluteExpiresAt'] === 'number' && Number.isFinite(raw['absoluteExpiresAt'])
                    ? raw['absoluteExpiresAt']
                    : 0,
                revoked: raw['revoked'] === true,
            }
        } catch (error) {
            if (isNotFoundError(error)) return null
            throw error
        }
    }
    const readPermissions = async (uid: string): Promise<string[]> => {
        const record = await callRpc('auth_dir_user_record', { p_uid: uid })
        const roleKey = isRecord(record) && typeof record['role_key'] === 'string' && record['role_key'].length > 0
            ? record['role_key']
            : ROLE_DEFAULT
        if (roleKey === ROLE_ADMIN) return toStringArray(await callRpc('auth_dir_permission_keys'))
        return toStringArray(await callRpc('auth_dir_role_permissions', { p_role: roleKey }))
    }
    return { getSession, readPermissions }
}
