/**
 * 统一 API 包络与错误码契约：定义前后端共享的响应形状与业务码。
 * 复用约定：Auth 系列端点统一采用 code===0 成功包络，与 apps 侧 unwrapApiResponse 一致。
 * 关键约束：本模块为纯常量与类型，零运行时依赖；错误码采用 HHPPCC 编码，禁止各端自行新增数字码。
 */

/** 统一响应包络：业务码为 0 时 data 有效，否则 message 说明原因 */
export interface ApiEnvelope<TData> {
    code: number
    message: string
    data: TData
    requestId: string
    timestamp: number
}

/** 业务错误码：与参考项目 cloudbaseone 的 ApiErrorCode 取值保持一致 */
export const ApiCode = {
    SUCCESS: 0,
    UNKNOWN: -1,
    BAD_REQUEST: 40000,
    UNAUTHORIZED: 40100,
    FORBIDDEN: 40300,
    NOT_FOUND: 40400,
    CONFLICT: 40900,
    RATE_LIMITED: 42900,
    INTERNAL_ERROR: 50000,
    SERVICE_UNAVAILABLE: 50300,
    GATEWAY_TIMEOUT: 50400,
} as const

export type ApiCodeValue = (typeof ApiCode)[keyof typeof ApiCode]
