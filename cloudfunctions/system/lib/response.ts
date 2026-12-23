/**
 * 日志查询响应契约：V4 四字段包络与统一错误归一。
 * 复用约定：包络由框架 shared/envelope 构造，错误归一使用 createEnvelopeNormalizer。
 * 关键约束：业务失败保留状态码与业务码，未识别异常只回固定文案，不回显堆栈或数据库错误。
 */
import { HttpInputError, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { failResponse, okResponse, type FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import type { SystemScope } from '../middleware/context'

export type SystemPayload = FunctionResponse<unknown, string>

export class SystemRequestError extends Error {
    readonly status: number
    readonly code: string

    constructor(status: number, code: string, message: string) {
        super(message)
        this.name = 'SystemRequestError'
        this.status = status
        this.code = code
    }
}

export function okResult<TData>(scope: SystemScope, data: TData, action: string): DispatchResult<SystemPayload> {
    scope.action = action
    return { status: 200, payload: okResponse(scope.requestId, data) }
}

function failure(scope: SystemScope, status: number, code: string, message: string): NormalizedFailure<SystemPayload> {
    return { status, payload: failResponse(scope.requestId, code, message) }
}

export function normalizeSystemError(error: unknown, scope: SystemScope): NormalizedFailure<SystemPayload> {
    if (error instanceof SystemRequestError) {
        return failure(scope, error.status, error.code, error.message)
    }
    if (error instanceof HttpInputError) {
        return failure(scope, error.status, 'BAD_REQUEST', error.message)
    }
    return failure(scope, 500, 'INTERNAL_ERROR', '请求处理失败，请稍后重试')
}

export const systemNormalizer = createEnvelopeNormalizer<SystemPayload, SystemScope>({
    mapError: normalizeSystemError,
    fallback: (_error, scope): NormalizedFailure<SystemPayload> => ({
        status: 500,
        payload: failResponse(scope.requestId, 'INTERNAL_ERROR', '请求处理失败，请稍后重试'),
    }),
})
