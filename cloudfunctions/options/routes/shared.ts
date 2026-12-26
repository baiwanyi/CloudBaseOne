/**
 * 路由公共构造：配置函数统一的路由定义类型、守卫组合与业务错误映射。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、服务调用与响应组装。
 * 关键约束：管理面守卫顺序固定为「来源 → JSON → 管理密钥 → 限流」；服务层字符串错误码在此统一映射。
 */
import type { OptionsScope } from '../middleware'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { OPTION_MESSAGES } from '../lib/messages'
import { OptionsRequestError, type OptionPayload } from '../lib/response'
import { createAdminGuard, createCidrGuard, createInternalGuard, createJsonGuard, createRateGuard } from '../middleware'

export type OptionRoute = RouteDefinition<OptionsScope, OptionPayload>

/** 管理面守卫组合：来源白名单 → JSON → IP 限流 → 管理/会话鉴权 → 身份限流 */
export function adminGuards(requiredPermission?: string): readonly HttpGuard<OptionsScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('public'),
        createAdminGuard(requiredPermission),
        createRateGuard('admin'),
    ]
}

/** 内部面守卫组合：来源 → JSON → IP 限流 → 内部密钥 → 身份限流 */
export function internalGuards(): readonly HttpGuard<OptionsScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('public'),
        createInternalGuard(),
        createRateGuard('internal'),
    ]
}

/** 公开面守卫组合：仅限流 */
export function publicGuards(): readonly HttpGuard<OptionsScope>[] {
    return [createRateGuard('public')]
}

/** 把服务层错误码映射为请求错误 */
export function mapServiceError(error: unknown): never {
    if (error instanceof OptionsRequestError) throw error
    const code = error instanceof Error ? error.message : ''
    const mapping: Record<string, [number, string, string]> = {
        KEY_DUPLICATE: [409, 'CONFLICT', OPTION_MESSAGES.keyDuplicate],
        VALUE_EMPTY: [400, 'PARAMS_INVALID', OPTION_MESSAGES.valueEmpty],
        VALUE_TOO_LARGE: [413, 'PAYLOAD_TOO_LARGE', OPTION_MESSAGES.valueTooLarge],
        VALUE_NOT_CANDIDATE: [400, 'PARAMS_INVALID', OPTION_MESSAGES.valueNotCandidate],
        BATCH_INVALID: [400, 'PARAMS_INVALID', OPTION_MESSAGES.batchInvalid],
        VERSION_CONFLICT: [409, 'CONFLICT', OPTION_MESSAGES.versionConflict],
        SYSTEM_IMMUTABLE: [403, 'AUTH_FORBIDDEN', OPTION_MESSAGES.systemImmutable],
        ROLLBACK_UNAVAILABLE: [400, 'ROLLBACK_UNAVAILABLE', OPTION_MESSAGES.rollbackUnavailable],
        NOT_FOUND: [404, 'NOT_FOUND', OPTION_MESSAGES.notFound],
        TENANT_MISSING: [400, 'PARAMS_INVALID', '缺少 tenantId'],
        ENCRYPT_KEY_MISSING: [500, 'INTERNAL_ERROR', OPTION_MESSAGES.encryptKeyMissing],
    }
    const entry = mapping[code]
    if (entry !== undefined) throw new OptionsRequestError(entry[0], entry[1], entry[2])
    throw error
}

/** 包装异步 handler：标注 action，服务异常统一映射 */
export async function handleRoute(
    scope: OptionsScope,
    action: string,
    run: () => Promise<DispatchResult<OptionPayload>>,
): Promise<DispatchResult<OptionPayload>> {
    scope.action = action
    try {
        return await run()
    } catch (error) {
        mapServiceError(error)
    }
}
