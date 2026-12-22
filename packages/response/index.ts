/**
 * V4 响应契约与统一解包：定义四字段包络、业务错误与保真解包函数。
 * 复用约定：V4 包络判定委托 cloudsdkone.normalizeFunctionResponse，成功以 result 键存在与否判定，不用真值判断。
 * 关键约束：result 为 null 也属于成功；失败响应仅 code/message/requestId，不输出旧版扩展字段。
 */

import { isRecord, normalizeFunctionResponse } from 'cloudsdkone'

/** V4 四字段响应包络：成功带 result，失败带 code/message */
export interface FunctionResponse<TResult = unknown, TCode extends string = string> {
    readonly code?: TCode
    readonly message?: string
    readonly result?: TResult
    readonly requestId: string
}

/** 最小错误形状：供错误归一与业务校验复用 */
export interface FunctionError<TCode extends string = string> {
    readonly code: TCode
    readonly message: string
}

/** 业务错误：携带 V4 字符串错误码，供调用方差异化处理 */
export class ApiBizError extends Error {
    readonly code: string

    constructor(code: string, message: string) {
        super(message)
        this.name = 'ApiBizError'
        this.code = code
    }
}

/** 统一解包：以 result 键存在判定成功，失败抛出带码业务错误 */
export function unwrapFunctionResponse<T>(body: unknown): T {
    if (!isRecord(body)) throw new Error('响应格式错误：期望对象类型')
    const response = {
        ...(typeof body['requestId'] === 'string' ? { requestId: body['requestId'] } : {}),
        ...(typeof body['code'] === 'string' ? { code: body['code'] } : {}),
        ...(typeof body['message'] === 'string' ? { message: body['message'] } : {}),
        ...('result' in body ? { result: body['result'] as T } : {}),
    }
    const normalized = normalizeFunctionResponse<T>(response)
    if (normalized.code === null) return normalized.result as T
    throw new ApiBizError(normalized.code, normalized.message ?? '请求失败')
}
