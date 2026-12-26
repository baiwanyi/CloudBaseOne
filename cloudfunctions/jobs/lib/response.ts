/**
 * 定时任务响应契约：V4 四字段包络、业务错误类型与统一错误归一。
 * 复用约定：包络由框架 shared/envelope 构造，成功带 result、失败带 code/message；与其它业务函数同一口径。
 * 关键约束：业务失败走 HTTP 4xx，未识别异常落 500 且只回固定文案，不回显数据库错误。
 */
import { HttpInputError, type DispatchResult, type RequestScopeBase } from 'cloudfunctionone/runtime/middleware'
import { failResponse, okResponse, type FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import type { NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'

export interface TimedScope extends RequestScopeBase {
    readonly startMono: number
    action: string
}

export type JobsPayload = FunctionResponse<unknown, string>

/** 业务错误：输入校验、鉴权与来源限制等显式失败 */
export class JobsError extends Error {
    readonly status: number
    readonly code: string

    constructor(status: number, code: string, message: string) {
        super(message)
        this.name = 'JobsError'
        this.status = status
        this.code = code
    }

    static is(error: unknown): error is JobsError {
        return (
            typeof error === 'object'
            && error !== null
            && 'name' in error
            && error.name === 'JobsError'
            && 'status' in error
            && 'code' in error
        )
    }
}

export function okResult<TData>(
    scope: TimedScope,
    data: TData,
    action: string | null = null,
): DispatchResult<JobsPayload> {
    if (action !== null) scope.action = action
    return { status: 200, payload: okResponse(scope.requestId, data) }
}

export function failResult(
    scope: TimedScope,
    status: number,
    code: string,
    message: string,
): DispatchResult<JobsPayload> {
    return { status, payload: failResponse(scope.requestId, code, message) }
}

function toFailure(
    scope: TimedScope,
    status: number,
    code: string,
    message: string,
): NormalizedFailure<JobsPayload> {
    return { status, payload: failResponse(scope.requestId, code, message) }
}

/** 统一错误归一：业务错误保留状态码与文案，其余落 500 固定文案 */
export function normalizeRouteError(error: unknown, scope: TimedScope): NormalizedFailure<JobsPayload> {
    if (JobsError.is(error)) {
        return toFailure(scope, error.status, error.code, error.message)
    }
    if (error instanceof HttpInputError) {
        return toFailure(scope, error.status, 'BAD_REQUEST', '请求参数不合法')
    }
    return toFailure(scope, 500, 'INTERNAL_ERROR', '任务调度服务异常')
}
