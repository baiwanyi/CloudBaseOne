/**
 * 内容响应契约：六字段包络、业务错误类型与统一错误归一。
 * 复用约定：包络由 runtime/shared/envelope 构造，与 options 保持同一口径。
 * 关键约束：业务失败走 HTTP 4xx，未识别异常落 500 且只回固定文案，不回显数据库错误。
 */
import { HttpInputError, type DispatchResult, type RequestScopeBase } from 'cloudfunctionone/runtime/middleware'
import { failEnvelope, okEnvelope, type Envelope, type EnvelopeMeta } from 'cloudfunctionone/runtime/shared/envelope'
import type { NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'

export const CONTENT_MESSAGES = {
    internal: '内容服务异常',
    notFound: '内容不存在',
    authMissing: '缺少访问凭据',
    permissionDenied: '权限不足，无法执行该操作',
    sourceForbidden: '来源不在白名单',
    contentTypeInvalid: '请求必须使用 application/json',
    rateLimited: '请求过于频繁，请稍后重试',
    tenantMissing: '缺少 tenantId',
    slugConflict: '标识已存在，请更换后重试',
} as const

export interface TimedScope extends RequestScopeBase {
    readonly startMono: number
    action: string
}

export type ContentPayload = Envelope<unknown, string>

/** 业务错误：输入校验、鉴权、冲突等显式失败 */
export class ContentRequestError extends Error {
    readonly status: number
    readonly code: string

    constructor(status: number, code: string, message: string) {
        super(message)
        this.name = 'ContentRequestError'
        this.status = status
        this.code = code
    }

    static is(error: unknown): error is ContentRequestError {
        return typeof error === 'object' && error !== null && 'name' in error && error.name === 'ContentRequestError'
            && 'status' in error && 'code' in error
    }
}

export function buildMeta(scope: TimedScope): EnvelopeMeta {
    return { attempts: 0, durationMs: performance.now() - scope.startMono }
}

export function okResult<TData>(scope: TimedScope, data: TData, action: string | null = null): DispatchResult<ContentPayload> {
    return { status: 200, payload: okEnvelope<TData, string>(scope.requestId, data, buildMeta(scope), action) }
}

export function failResult(
    scope: TimedScope,
    status: number,
    code: string,
    message: string,
): DispatchResult<ContentPayload> {
    return {
        status,
        payload: failEnvelope<Record<string, unknown>, string>(scope.requestId, scope.action, {
            code,
            errcode: null,
            message,
            retryable: false,
        }, buildMeta(scope)),
    }
}

export function notFoundResult(scope: TimedScope): DispatchResult<ContentPayload> {
    return failResult(scope, 404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
}

function toFailure(scope: TimedScope, status: number, code: string, message: string): NormalizedFailure<ContentPayload> {
    return {
        status,
        payload: failEnvelope<Record<string, unknown>, string>(scope.requestId, scope.action, {
            code,
            errcode: null,
            message,
            retryable: false,
        }, buildMeta(scope)),
    }
}

/** 统一错误归一：业务错误保留状态码与文案，其余落 500 固定文案 */
export function normalizeRouteError(error: unknown, scope: TimedScope): NormalizedFailure<ContentPayload> {
    if (ContentRequestError.is(error)) {
        return toFailure(scope, error.status, error.code, error.message)
    }
    if (error instanceof HttpInputError) {
        const code = error.status === 405 ? 'METHOD_NOT_ALLOWED'
            : error.status === 413 ? 'PAYLOAD_TOO_LARGE'
                : error.status === 415 ? 'CONTENT_TYPE_INVALID' : 'BAD_REQUEST'
        return toFailure(scope, error.status, code, error.message)
    }
    return toFailure(scope, 500, 'INTERNAL_ERROR', CONTENT_MESSAGES.internal)
}
