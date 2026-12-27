/**
 * 小程序店员短期会话：服务端 HMAC-SHA256 签名与校验，权限码由 tenant_user 角色矩阵推导。
 * 复用约定：与 CloudBase Auth Bearer 并存，t1. 前缀令牌由终端守卫解析，Web 后台仍走原会话守卫。
 * 关键约束：密钥仅从环境变量读取且不下发端侧；令牌 12 小时有效，签名恒定时间比较，过期或签名失配一律 401。
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { HttpGuard } from 'cloudfunctionone/runtime/middleware'

const TOKEN_PREFIX = 't1.'
const DEFAULT_TTL_SECONDS = 12 * 3600

export interface TerminalSessionPayload {
    readonly uid: string
    readonly tenantId: number
    readonly roleCode: string
    readonly permissions: readonly string[]
    readonly storeId: number | null
    readonly exp: number
}

export interface TerminalSessionScope {
    uid: string | null
    tenantId: number | null
    permissions: readonly string[]
    authMode: string
}

export class TerminalSessionError extends Error {
    readonly status: number
    readonly code: string

    constructor(status: number, code: string, message: string) {
        super(message)
        this.name = 'TerminalSessionError'
        this.status = status
        this.code = code
    }
}

export function signTerminalSession(
    input: Omit<TerminalSessionPayload, 'exp'>,
    secret: string,
    ttlSeconds = DEFAULT_TTL_SECONDS,
): { token: string; expiresAt: string } {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds
    const body = Buffer.from(JSON.stringify({ ...input, exp }), 'utf8').toString('base64url')
    const signature = createHmac('sha256', secret).update(body).digest('base64url')
    return {
        token: `${TOKEN_PREFIX}${body}.${signature}`,
        expiresAt: new Date(exp * 1000).toISOString(),
    }
}

export function verifyTerminalSession(token: string, secret: string): TerminalSessionPayload | null {
    if (!token.startsWith(TOKEN_PREFIX)) return null
    const parts = token.slice(TOKEN_PREFIX.length).split('.')
    if (parts.length !== 2) return null
    const [body, signature] = parts
    if (!body || !signature) return null
    const expected = createHmac('sha256', secret).update(body).digest('base64url')
    const left = Buffer.from(signature, 'utf8')
    const right = Buffer.from(expected, 'utf8')
    if (left.length !== right.length || !timingSafeEqual(left, right)) return null
    try {
        const parsed: unknown = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
        if (typeof parsed !== 'object' || parsed === null) return null
        const value = parsed as Record<string, unknown>
        const uid = value['uid']
        const tenantId = value['tenantId']
        const roleCode = value['roleCode']
        const permissions = value['permissions']
        const exp = value['exp']
        const storeId = value['storeId']
        if (
            typeof uid !== 'string' || uid.length === 0
            || typeof tenantId !== 'number' || tenantId <= 0
            || typeof roleCode !== 'string' || roleCode.length === 0
            || !Array.isArray(permissions) || !permissions.every((item) => typeof item === 'string')
            || typeof exp !== 'number' || exp <= Math.floor(Date.now() / 1000)
        ) {
            return null
        }
        return {
            uid,
            tenantId,
            roleCode,
            permissions,
            storeId: typeof storeId === 'number' ? storeId : null,
            exp,
        }
    } catch {
        return null
    }
}

export function createTerminalSessionGuard<TScope extends TerminalSessionScope>(
    secret: string | null,
    requiredPermission?: string,
): HttpGuard<TScope> {
    return (request, scope): void => {
        if (secret === null) {
            throw new TerminalSessionError(503, 'TERMINAL_SESSION_NOT_CONFIGURED', '终端会话密钥未配置')
        }
        const authorization = request.headers['authorization'] ?? ''
        const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : ''
        const payload = verifyTerminalSession(token, secret)
        if (payload === null) {
            throw new TerminalSessionError(401, 'AUTH_EXPIRED', '店员登录态无效或已过期，请重新登录')
        }
        if (requiredPermission && !payload.permissions.includes(requiredPermission)) {
            throw new TerminalSessionError(403, 'AUTH_FORBIDDEN', '权限不足，无法执行该操作')
        }
        scope.uid = payload.uid
        scope.tenantId = payload.tenantId
        scope.permissions = payload.permissions
        scope.authMode = 'session'
    }
}

/** 同时支持终端 HMAC 令牌（t1. 前缀）与 CloudBase Auth Bearer 的守卫组合 */
export function createTerminalOrSessionGuard<TScope extends TerminalSessionScope>(
    secret: string | null,
    requiredPermission: string,
    sessionGuard: HttpGuard<TScope>,
): HttpGuard<TScope> {
    const terminalGuard = createTerminalSessionGuard<TScope>(secret, requiredPermission)
    return async (request, scope): Promise<void> => {
        const authorization = request.headers['authorization'] ?? ''
        if (authorization.startsWith(`Bearer ${TOKEN_PREFIX}`)) {
            terminalGuard(request, scope)
            return
        }
        await sessionGuard(request, scope)
    }
}
