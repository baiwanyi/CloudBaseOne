/**
 * 系统配置响应契约：V4 四字段包络、业务错误类型与统一错误归一。
 * 复用约定：包络由框架 shared/envelope 构造，成功带 result、失败带 code/message；重试秒数经作用域输出响应头。
 * 关键约束：业务失败走 HTTP 4xx，未识别异常落 500 且只回固定文案；未知异常不回显数据库错误。
 */
import { type DispatchResult, HttpInputError, type RequestScopeBase } from 'cloudfunctionone/runtime/middleware'
import { failResponse, okResponse, type FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import { OPTION_MESSAGES } from './messages'
import type { NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'

export interface TimedScope extends RequestScopeBase {
    readonly startMono: number
    action: string
    /** 可重试失败的重试秒数，供入口输出 Retry-After；无重试要求时为 null */
    retryAfterSeconds: number | null
}

export type OptionPayload = FunctionResponse<unknown, string>

/** 业务错误：输入校验、鉴权、冲突等显式失败 */
export class OptionsRequestError extends Error {
    readonly status: number
    readonly code: string
    readonly retryable: boolean
    readonly retryAfterSeconds: number | undefined

    constructor(status: number, code: string, message: string, retryable = false, retryAfterSeconds?: number) {
        super(message)
        this.name = 'OptionsRequestError'
        this.status = status
        this.code = code
        this.retryable = retryable
        this.retryAfterSeconds = retryAfterSeconds
    }

    static is(error: unknown): error is OptionsRequestError {
        if (typeof error !== 'object' || error === null) return false
        return 'name' in error && error.name === 'OptionsRequestError' && 'status' in error && 'code' in error
    }
}

/** 回填重试提示：仅可重试且携带秒数时写入作用域，供响应头输出 */
function applyRetryAfter(scope: TimedScope, retryable: boolean, retryAfterSeconds?: number): void {
    scope.retryAfterSeconds = retryable && typeof retryAfterSeconds === 'number' ? retryAfterSeconds : null
}

export function okResult<TData>(
    scope: TimedScope,
    data: TData,
    action: string | null = null,
): DispatchResult<OptionPayload> {
    if (action !== null) scope.action = action
    return { status: 200, payload: okResponse(scope.requestId, data) }
}

export function failResult(
    scope: TimedScope,
    status: number,
    code: string,
    message: string,
    retryable = false,
    retryAfterSeconds?: number,
): DispatchResult<OptionPayload> {
    applyRetryAfter(scope, retryable, retryAfterSeconds)
    return { status, payload: failResponse(scope.requestId, code, message) }
}

interface FailureFields {
    readonly code: string
    readonly message: string
    readonly retryable: boolean
    readonly retryAfterSeconds?: number
}

function toFailure(scope: TimedScope, status: number, fields: FailureFields): NormalizedFailure<OptionPayload> {
    applyRetryAfter(scope, fields.retryable, fields.retryAfterSeconds)
    return { status, payload: failResponse(scope.requestId, fields.code, fields.message) }
}

/** 统一错误归一：业务错误保留状态码与文案，其余落 500 固定文案 */
export function normalizeRouteError(error: unknown, scope: TimedScope): NormalizedFailure<OptionPayload> {
    if (OptionsRequestError.is(error)) {
        return toFailure(scope, error.status, {
            code: error.code,
            message: error.message,
            retryable: error.retryable,
            ...(error.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: error.retryAfterSeconds }),
        })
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
        return toFailure(scope, error.status, { code, message: error.message, retryable: false })
    }
    return toFailure(scope, 500, { code: 'INTERNAL_ERROR', message: OPTION_MESSAGES.internal, retryable: false })
}

export function notFoundResult(scope: TimedScope): DispatchResult<OptionPayload> {
    return failResult(scope, 404, 'NOT_FOUND', OPTION_MESSAGES.notFound)
}
