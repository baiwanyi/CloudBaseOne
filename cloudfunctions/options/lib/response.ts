/**
 * 系统配置响应契约：六字段包络、业务错误类型与统一错误归一。
 * 复用约定：包络由 shared/envelope 构造，计时用单调时钟起点，与审计和日志共用口径。
 * 关键约束：业务失败走 HTTP 200 + ok:false，输入/鉴权/限流用 4xx，未识别异常落 500 且只回固定文案。
 */
import { type DispatchResult, HttpInputError, type RequestScopeBase } from 'cloudfunctionone/runtime/middleware'
import { type Envelope, type EnvelopeMeta, failEnvelope, okEnvelope } from 'cloudfunctionone/runtime/shared/envelope'
import { OPTION_MESSAGES } from './messages'
import type { NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'

export interface TimedScope extends RequestScopeBase {
    readonly startMono: number
    action: string
}

export type OptionPayload = Envelope<unknown, string>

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
        return 'name' in error && error.name === 'OptionsRequestError'
            && 'status' in error && 'code' in error
    }
}

export function buildMeta(scope: TimedScope): EnvelopeMeta {
    return { attempts: 0, durationMs: performance.now() - scope.startMono }
}

export function okResult<TData>(scope: TimedScope, data: TData, action: string | null = null): DispatchResult<OptionPayload> {
    return { status: 200, payload: okEnvelope<TData, string>(scope.requestId, data, buildMeta(scope), action) }
}

export function failResult(
    scope: TimedScope,
    status: number,
    code: string,
    message: string,
    retryable = false,
    retryAfterSeconds?: number,
): DispatchResult<OptionPayload> {
    return {
        status,
        payload: failEnvelope<Record<string, unknown>, string>(scope.requestId, scope.action, {
            code,
            errcode: null,
            message,
            retryable,
            ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
        }, buildMeta(scope)),
    }
}

interface FailureFields {
    readonly code: string
    readonly message: string
    readonly retryable: boolean
    readonly retryAfterSeconds?: number
}

function toFailure(scope: TimedScope, status: number, fields: FailureFields): NormalizedFailure<OptionPayload> {
    return {
        status,
        payload: failEnvelope<Record<string, unknown>, string>(scope.requestId, scope.action, {
            code: fields.code,
            errcode: null,
            message: fields.message,
            retryable: fields.retryable,
            ...(fields.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: fields.retryAfterSeconds }),
        }, buildMeta(scope)),
    }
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
        const code = error.status === 405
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
