/**
 * 应用统一请求工具：基于 @packages/http 建立请求实例并提供服务层请求辅助。
 * 复用约定：网关地址、CSRF Token 读取与响应解包由本应用注入；业务端点统一经 requestWithTenant 注入租户标识。
 * 关键约束：请求路径必须为以 / 开头的同源相对路径；4xx 不进入重试；租户标识固定且不可被调用方覆写。
 */
import { API_BASE_URL } from '@apps/cloudbase/config'
import { createHttpClient, unwrapFunctionResponse, type HttpClient } from '@packages/http'
import { OPTIONS_TENANT_ID } from './constants'
import { getCsrfToken } from './token-store'

/** 应用请求实例：注入网关地址、CSRF 读取与 V4 解包 */
const client: HttpClient = createHttpClient({
    baseUrl: API_BASE_URL,
    getCsrfToken,
    unwrap: unwrapFunctionResponse,
})

export const { request, requestBlob, createApiClient, registerUnauthorizedRecovery } = client

/** 服务层附加请求选项：仅透传取消信号与超时，避免与 @packages/http 的 RequestOptions 混淆 */
export interface ServiceRequestOptions {
    signal?: AbortSignal
    timeoutMs?: number
}

/** 读取 CSRF Token 并构造请求头，供 GET 请求显式携带以通过会话鉴权 */
export function csrfHeaders(): Record<string, string> {
    const token = getCsrfToken()
    return token === null ? {} : { 'x-csrf-token': token }
}

/** 携带租户标识的服务端点 POST 请求：路径前缀与租户标识由本模块拼接 */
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
        body: JSON.stringify({ ...body, tenantId: OPTIONS_TENANT_ID }),
    })
}
