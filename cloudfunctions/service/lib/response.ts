/**
 * 服务响应契约：V4 四字段包络、业务错误类型与统一错误归一。
 * 复用约定：包络由框架 shared/envelope 构造，成功带 result、失败带 code/message；与 content/options 同一口径。
 * 关键约束：业务失败走 HTTP 4xx，未识别异常落 500 且只回固定文案，不回显数据库错误。
 */
import { HttpInputError, type DispatchResult, type RequestScopeBase } from 'cloudfunctionone/runtime/middleware'
import { failResponse, okResponse, type FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import { TerminalSessionError } from '@packages/fn'
import type { NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'

export const SERVICE_MESSAGES = {
    internal: '服务异常',
    notFound: '资源不存在',
    authMissing: '缺少访问凭据',
    permissionDenied: '权限不足，无法执行该操作',
    sourceForbidden: '来源不在白名单',
    contentTypeInvalid: '请求必须使用 application/json',
    rateLimited: '请求过于频繁，请稍后重试',
    tenantMissing: '缺少 tenantId',
} as const

export interface TimedScope extends RequestScopeBase {
    readonly startMono: number
    action: string
}

export type ServicePayload = FunctionResponse<unknown, string>

/** 业务错误：输入校验、鉴权、冲突与不存在等显式失败 */
export class ServiceRequestError extends Error {
    readonly status: number
    readonly code: string

    constructor(status: number, code: string, message: string) {
        super(message)
        this.name = 'ServiceRequestError'
        this.status = status
        this.code = code
    }

    static is(error: unknown): error is ServiceRequestError {
        return (
            typeof error === 'object' &&
            error !== null &&
            'name' in error &&
            error.name === 'ServiceRequestError' &&
            'status' in error &&
            'code' in error
        )
    }
}

export function okResult<TData>(
    scope: TimedScope,
    data: TData,
    action: string | null = null,
): DispatchResult<ServicePayload> {
    if (action !== null) scope.action = action
    return { status: 200, payload: okResponse(scope.requestId, data) }
}

export function failResult(
    scope: TimedScope,
    status: number,
    code: string,
    message: string,
): DispatchResult<ServicePayload> {
    return { status, payload: failResponse(scope.requestId, code, message) }
}

export function notFoundResult(scope: TimedScope): DispatchResult<ServicePayload> {
    return failResult(scope, 404, 'NOT_FOUND', SERVICE_MESSAGES.notFound)
}

function toFailure(
    scope: TimedScope,
    status: number,
    code: string,
    message: string,
): NormalizedFailure<ServicePayload> {
    return { status, payload: failResponse(scope.requestId, code, message) }
}

/** 统一错误归一：业务错误保留状态码与文案，其余落 500 固定文案 */
export function normalizeRouteError(error: unknown, scope: TimedScope): NormalizedFailure<ServicePayload> {
    if (error instanceof TerminalSessionError) {
        return toFailure(scope, error.status, error.code, error.message)
    }
    if (ServiceRequestError.is(error)) {
        return toFailure(scope, error.status, error.code, error.message)
    }
    if (error instanceof HttpInputError) {
        const code =
            error.status === 405
                ? 'METHOD_NOT_ALLOWED'
                : error.status === 413
                  ? 'PAYLOAD_TOO_LARGE'
                  : error.status === 415
                    ? 'CONTENT_TYPE_INVALID'
                    : 'BAD_REQUEST'
        return toFailure(scope, error.status, code, error.message)
    }
    const message = error instanceof Error ? `${error.name}: ${error.message}` : '未知异常'
    console.info(JSON.stringify({ '[service][未识别异常]': message.slice(0, 300) }))
    return toFailure(scope, 500, 'INTERNAL_ERROR', SERVICE_MESSAGES.internal)
}
