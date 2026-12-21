/**
 * 认证响应归一：构造 code===0 包络与业务错误，统一异常到 HTTP 状态映射。
 * 复用约定：前端 request/unwrapApiResponse 按此包络解包，Auth 系列端点不引入六字段包络。
 * 关键约束：未知异常只回固定文案与 INTERNAL_ERROR，不回显堆栈、密钥或内部错误细节。
 */
import { ApiCode } from '@packages/contracts'
import type { ApiEnvelope } from '@packages/contracts'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'

/** 认证业务错误：携带业务码与 HTTP 状态，文案对用户安全 */
export class AuthRequestError extends Error {
    readonly status: number
    readonly code: number

    constructor(status: number, code: number, message: string) {
        super(message)
        this.name = 'AuthRequestError'
        this.status = status
        this.code = code
    }
}

/** 构造成功包络 */
export function okResult<TData>(
    requestId: string,
    data: TData,
    status = 200,
): DispatchResult<ApiEnvelope<TData>> {
    return {
        status,
        payload: {
            code: ApiCode.SUCCESS,
            message: 'ok',
            data,
            requestId,
            timestamp: Date.now(),
        },
    }
}

/** 构造失败包络：data 以 null 填充，保持包络字段恒定 */
export function failResult<TData = null>(
    requestId: string,
    code: number,
    message: string,
    status = 200,
): DispatchResult<ApiEnvelope<TData | null>> {
    return {
        status,
        payload: {
            code,
            message,
            data: null,
            requestId,
            timestamp: Date.now(),
        },
    }
}

/** 判断错误是否为 AuthRequestError */
export function isAuthRequestError(error: unknown): error is AuthRequestError {
    return error instanceof AuthRequestError
}

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 构造可日志输出的异常摘要：仅错误名、码与截断消息，不含堆栈与请求内容 */
function summarizeError(error: unknown): string {
    const name = error instanceof Error ? error.name : typeof error
    const rawMessage = error instanceof Error ? error.message : String(error)
    const message = rawMessage.slice(0, 200)
    const code: unknown = isRecord(error) ? Reflect.get(error, 'code') : undefined
    const codeText = typeof code === 'string' || typeof code === 'number' ? `(${String(code)})` : ''
    return `${name}${codeText}: ${message}`
}

/** 错误归一：业务错误保留码与文案，其余落 INTERNAL_ERROR 固定文案，并在服务端记录脱敏摘要 */
export function normalizeError(requestId: string, error: unknown): DispatchResult<ApiEnvelope<null>> {
    if (isAuthRequestError(error)) {
        return failResult(requestId, error.code, error.message, error.status)
    }
    console.error(`[Auth] ${requestId} 未处理异常 ${summarizeError(error)}`)
    return failResult(requestId, ApiCode.INTERNAL_ERROR, '请求处理失败，请稍后重试', 500)
}
