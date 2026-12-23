/**
 * 认证响应归一：构造 V4 四字段包络与业务错误，统一异常到 HTTP 状态映射。
 * 复用约定：包络由框架 shared/envelope 构造，成功带 result、失败带 code/message，与其余云函数同口径。
 * 关键约束：未知异常只回固定文案与 INTERNAL_ERROR，不回显堆栈、密钥或内部错误细节；存储不可用映射 503。
 */
import { redactErrorText } from '@cloudbaseone/fn'
import { HttpInputError, isRecord } from 'cloudfunctionone/runtime/middleware'
import { failResponse, okResponse, type FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'

/** 认证业务错误：携带业务码与 HTTP 状态，文案对用户安全 */
export class AuthRequestError extends Error {
    readonly status: number
    readonly code: string

    constructor(status: number, code: string, message: string) {
        super(message)
        this.name = 'AuthRequestError'
        this.status = status
        this.code = code
    }
}

/** 认证存储不可用错误：区分系统故障与真实超限/未撤销，确保 fail-closed 且可观测 */
export class AuthStorageError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'AuthStorageError'
    }
}

/** 构造成功包络 */
export function okResult<TData>(
    requestId: string,
    data: TData,
    status = 200,
): DispatchResult<FunctionResponse<TData>> {
    return {
        status,
        payload: okResponse(requestId, data),
    }
}

/** 构造失败包络：仅带 code/message 与 requestId */
export function failResult(
    requestId: string,
    code: string,
    message: string,
    status = 200,
): DispatchResult<FunctionResponse<null>> {
    return {
        status,
        payload: failResponse(requestId, code, message),
    }
}

/** 判断错误是否为 AuthRequestError */
export function isAuthRequestError(error: unknown): error is AuthRequestError {
    return error instanceof AuthRequestError
}

/** 构造可日志输出的异常摘要：仅错误名、码与脱敏截断消息，不含堆栈与请求内容 */
function summarizeError(error: unknown): string {
    const name = error instanceof Error ? error.name : typeof error
    const rawMessage = error instanceof Error ? error.message : String(error)
    const message = redactErrorText(rawMessage, 200)
    const code: unknown = isRecord(error) ? Reflect.get(error, 'code') : undefined
    const codeText = typeof code === 'string' || typeof code === 'number' ? `(${String(code)})` : ''
    return `${name}${codeText}: ${message}`
}

/** 错误归一：业务错误保留码与文案，存储不可用返回 503，其余落 INTERNAL_ERROR 固定文案 */
export function normalizeError(requestId: string, error: unknown): DispatchResult<FunctionResponse<null>> {
    if (isAuthRequestError(error)) {
        return failResult(requestId, error.code, error.message, error.status)
    }
    if (error instanceof HttpInputError) {
        return failResult(requestId, 'BAD_REQUEST', error.message, error.status)
    }
    if (error instanceof AuthStorageError) {
        console.log(`[Auth] ${requestId} 存储不可用 ${summarizeError(error)}`)
        return failResult(requestId, 'SERVICE_UNAVAILABLE', '认证服务暂时不可用，请稍后重试', 503)
    }
    console.log(`[Auth] ${requestId} 未处理异常 ${summarizeError(error)}`)
    return failResult(requestId, 'INTERNAL_ERROR', '请求处理失败，请稍后重试', 500)
}
