/**
 * 统一请求工具：基于 @cloudbaseone/http-client 建立本应用的请求实例。
 * 复用约定：网关地址、CSRF Token 读取与响应解包由本应用注入，请求内核不在应用内重复实现。
 * 关键约束：请求路径必须为以 / 开头的同源相对路径；4xx 错误不进入重试。
 */
import { createHttpClient, type HttpClient } from '@cloudbaseone/http-client'
import { API_BASE_URL } from '@apps/cloudbase'
import { unwrapApiResponse } from './api-response'
import { getCsrfToken } from './token-store'

/** 应用请求实例：注入网关地址、CSRF 读取与 V4 解包 */
const client: HttpClient = createHttpClient({
    baseUrl: API_BASE_URL,
    getCsrfToken,
    unwrap: unwrapApiResponse,
})

export const { request, requestBlob, createApiClient, registerUnauthorizedRecovery } = client
export { RequestStatusError } from '@cloudbaseone/http-client'
