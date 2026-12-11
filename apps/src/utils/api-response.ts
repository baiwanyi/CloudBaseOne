/**
 * 统一 API 响应解包，定义业务错误类型与响应体解析规则。
 * 复用约定：所有请求工具共用本模块，调用方按 ApiBizError.code 做差异化处理。
 * 关键约束：仅接受 code 为 0 的成功响应，非零一律抛出可识别的业务错误。
 */
export class ApiBizError extends Error {
    readonly code: number

    constructor(code: number, message: string) {
        super(message)
        this.name = 'ApiBizError'
        this.code = code
    }
}

/** 解包统一响应体并返回 data 字段 */
export function unwrapApiResponse<T>(body: unknown): T {
    if (!body || typeof body !== 'object') {
        throw new Error('响应格式错误：期望对象类型')
    }
    const response = body as Record<string, unknown>
    const code = response.code
    if (typeof code !== 'number') {
        throw new Error('响应格式错误：缺少业务状态码')
    }
    if (code !== 0) {
        const message = typeof response.message === 'string' ? response.message : '请求失败'
        throw new ApiBizError(code, message)
    }
    return response.data as T
}
