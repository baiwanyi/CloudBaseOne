/**
 * 系统配置会话鉴权：读取 auth 云函数签发的 wbo_sid 会话，校验 CSRF 并加载权限码。
 * 复用约定：Cookie 名、会话文档结构、CSRF 算法与 auth 云函数一致；权限码经 auth_dir_* RPC 读取。
 * 关键约束：会话必须未撤销未过期；CSRF 恒定时间比较；权限查询异常上抛，不静默放行。
 */
import { hmacSha256Hex, isEqualDigest } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, DatabaseService } from 'cloudfunctionone/sdk'
import { getConfig } from './config'

/** HttpOnly 会话 Cookie 名，需与 auth 云函数一致 */
export const SESSION_COOKIE_NAME = 'wbo_sid'

/** CSRF 请求头名 */
export const CSRF_HEADER_NAME = 'x-csrf-token'

/** 会话视图：鉴权所需的最小字段 */
export interface SessionView {
    readonly uid: string
    readonly expiresAt: number
    readonly revoked: boolean
}

/** 会话数据源：由文档库适配，测试可注入内存实现 */
export interface SessionAuthStore {
    readonly getSession: (sid: string) => Promise<SessionView | null>
    readonly readPermissions: (uid: string) => Promise<string[]>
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

/** 鉴权结果：会话 uid 与其权限码集合 */
export interface SessionIdentity {
    readonly uid: string
    readonly sid: string
    readonly permissions: readonly string[]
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
    if (session === null || session.revoked || session.expiresAt <= nowMs) return null
    const permissions = await store.readPermissions(session.uid)
    return { uid: session.uid, sid, permissions }
}

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 收窄字符串数组 */
function toStringArray(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/** 判定文档不存在错误 */
function isNotFoundError(error: unknown): boolean {
    const message = error instanceof Error ? `${error.name} ${error.message}`.toUpperCase() : ''
    return message.includes('NOT FOUND') || message.includes('NOT_FOUND') || message.includes('DOCUMENT_NOT_EXIST')
}

/** 判定集合不存在错误 */
function isCollectionMissingError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : ''
    return /db or table not exist|collection.*not exist|table not exist/iu.test(message)
}

/** 判定集合已存在错误 */
function isTableExistsError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : ''
    return /table\s+exist|already\s+exist|已存在/iu.test(message)
}

const SESSION_COLLECTION = 'auth_sessions'
const ROLE_ADMIN = 'admin'
const ROLE_DEFAULT = 'user'

/** 基于 CloudBase 文档库与 PG RPC 构造会话数据源 */
export function createSessionAuthStore(): SessionAuthStore {
    let service: DatabaseService | null = null
    let app: ReturnType<typeof CloudBaseApp.getInstance> | null = null
    const getApp = (): ReturnType<typeof CloudBaseApp.getInstance> => {
        if (app === null) {
            const config = getConfig()
            app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                ...(config.apiKey === null ? {} : { accessKey: config.apiKey }),
            })
        }
        return app
    }
    const getService = (): DatabaseService => {
        if (service === null) service = new DatabaseService(getApp())
        return service
    }
    const callRpc = async (fn: string, args: Record<string, unknown> = {}): Promise<unknown> => {
        const result: unknown = await getApp().raw.rdb().rpc(fn, args)
        if (!isRecord(result)) throw new Error(`RPC ${fn} 响应格式错误`)
        const error: unknown = result['error']
        if (error !== undefined && error !== null) {
            const message = isRecord(error) && typeof error['message'] === 'string' ? error['message'] : ''
            throw new Error(message.length > 0 ? message : `RPC ${fn} 调用失败`)
        }
        return result['data']
    }

    const getSession = async (sid: string): Promise<SessionView | null> => {
        try {
            const result = await getService().collection(SESSION_COLLECTION).doc(sid).get()
            const raw = result.data[0]
            if (!isRecord(raw)) return null
            const uid = typeof raw['uid'] === 'string' ? raw['uid'] : ''
            if (uid.length === 0) return null
            return {
                uid,
                expiresAt: typeof raw['expiresAt'] === 'number' && Number.isFinite(raw['expiresAt']) ? raw['expiresAt'] : 0,
                revoked: raw['revoked'] === true,
            }
        } catch (error) {
            if (isNotFoundError(error)) return null
            if (isCollectionMissingError(error)) {
                try {
                    await getService().createCollection(SESSION_COLLECTION)
                } catch (createError) {
                    if (!isTableExistsError(createError)) throw createError
                }
                return null
            }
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
