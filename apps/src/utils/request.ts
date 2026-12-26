/**
 * 应用统一请求工具：基于 @packages/http 建立请求实例并提供服务层请求辅助。
 * 复用约定：网关地址、CloudBase Auth 访问令牌读取与响应解包由本应用注入；业务端点统一经 requestWithTenant 发送 POST 请求。
 * 关键约束：请求路径必须为以 / 开头的同源相对路径；4xx 不进入重试；租户由服务端身份推导，请求体不携带租户标识。
 */
import { API_BASE_URL } from '@apps/cloudbase/config'
import { getAccessToken } from '@apps/cloudbase/token-reader'
import { createHttpClient, unwrapFunctionResponse, type HttpClient } from '@packages/http'

/** 应用请求实例：注入网关地址、Bearer 令牌读取与 V4 解包 */
const client: HttpClient = createHttpClient({
    baseUrl: API_BASE_URL,
    getAuthHeaders: async (): Promise<Record<string, string>> => {
        const token = await getAccessToken()
        return token === null ? {} : { Authorization: `Bearer ${token}` }
    },
    unwrap: unwrapFunctionResponse,
})

export const { request, requestBlob, createApiClient, registerUnauthorizedRecovery } = client

/** 服务层附加请求选项：仅透传取消信号与超时，避免与 @packages/http 的 RequestOptions 混淆 */
export interface ServiceRequestOptions {
    signal?: AbortSignal
    timeoutMs?: number
}

/** 服务端点 POST 请求：路径前缀由常量拼接，租户标识由服务端推导 */
export function requestWithTenant<T>(
    prefix: string,
    path: string,
    body: Record<string, unknown>,
    options?: ServiceRequestOptions,
): Promise<T> {
    return request<T>(`${prefix}${path}`, {
        method: 'POST',
        ...(options?.signal === undefined ? {} : { signal: options.signal }),
        ...(options?.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
        body: JSON.stringify(body),
    })
}
