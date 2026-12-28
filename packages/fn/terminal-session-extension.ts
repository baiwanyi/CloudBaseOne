/**
 * 基座终端会话扩展桩：基座仓与纯基座构建不签发与校验 t1. 终端令牌。
 * 复用约定：与业务项目 modules/mall/shared/cloudbase/terminal-session.ts 导出同名符号，供基座 auth 终端登录路由调用。
 * 关键约束：默认签发与校验一律失败，不持有任何业务密钥；业务项目由 @business-terminal-session 覆盖本文件。
 */
export interface TerminalSessionPayload {
    readonly uid: string
    readonly tenantId: number
    readonly roleCode: string
    readonly permissions: readonly string[]
    readonly storeId: number | null
    readonly exp: number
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
    _input: Omit<TerminalSessionPayload, 'exp'>,
    _secret: string,
    _ttlSeconds = 12 * 3600,
): { token: string; expiresAt: string } {
    throw new TerminalSessionError(503, 'BUSINESS_CAPABILITY_UNAVAILABLE', '终端会话能力由业务项目提供')
}

export function verifyTerminalSession(_token: string, _secret: string): TerminalSessionPayload | null {
    return null
}
