/**
 * 系统配置服务：封装公开批量读取与会话鉴权的管理端点调用。
 * 复用约定：走 @apps/utils 统一请求内核，解析 V4 包络；管理端点携带 HttpOnly Cookie 与 CSRF Token。
 * 关键约束：公开端点不下发管理凭据；管理端点不持有任何管理密钥，仅凭会话 Cookie + CSRF 调用；secret 明文不落前端。
 */
import { OPTIONS_TENANT_ID, request, unwrapApiResponse } from '@apps/utils'

export type PublicOptionValues = Record<string, string | null>

/** 管理端配置项 DTO，与后端 OptionDto 对齐 */
export interface OptionDto {
    key: string
    value: string
    valueType: string
    group: string
    desc: string | null
    status: number
    isEncrypted: boolean
    version: number
}

/** 管理端分组配置映射 */
export type OptionGroupMap = Record<string, OptionDto[]>

interface RequestOptions {
    signal?: AbortSignal
    timeoutMs?: number
}

/** V4 包络解包别名：保留服务层对外符号，语义统一为 result 判定 */
export const unwrapOptionsEnvelope = unwrapApiResponse

/** 批量读取公开白名单配置：非白名单与 secret 键由后端静默忽略 */
export function fetchPublicOptions(
    keys: readonly string[],
    options?: RequestOptions,
): Promise<PublicOptionValues> {
    return request<PublicOptionValues>('/options/public/batch', {
        method: 'POST',
        ...(options?.signal === undefined ? {} : { signal: options.signal }),
        ...(options?.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
        body: JSON.stringify({ tenantId: OPTIONS_TENANT_ID, keys }),
    })
}

/** 管理端点通用请求：携带会话 Cookie 与 CSRF Token，由统一请求内核注入 */
function requestAdmin<T>(path: string, body: Record<string, unknown>, options?: RequestOptions): Promise<T> {
    return request<T>(`/options${path}`, {
        method: 'POST',
        ...(options?.signal === undefined ? {} : { signal: options.signal }),
        ...(options?.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
        body: JSON.stringify({ tenantId: OPTIONS_TENANT_ID, ...body }),
    })
}

/** 管理端配置服务：全部经会话 Cookie + CSRF 鉴权，前端不持有任何管理密钥 */
export const optionsAdminService = {
    listGrouped: (options?: RequestOptions): Promise<{ groups: OptionGroupMap }> =>
        requestAdmin('/admin/list', {}, options),

    get: (key: string, options?: RequestOptions): Promise<{ key: string; value: string }> =>
        requestAdmin('/admin/get', { key }, options),

    create: (key: string, value: string, options?: RequestOptions): Promise<{ option: OptionDto }> =>
        requestAdmin('/admin/create', { key, value }, options),

    update: (key: string, value: string, version: number, options?: RequestOptions): Promise<{ option: OptionDto }> =>
        requestAdmin('/admin/update', { key, value, version }, options),

    remove: (key: string, options?: RequestOptions): Promise<{ key: string }> =>
        requestAdmin('/admin/delete', { key }, options),

    toggle: (key: string, version: number, options?: RequestOptions): Promise<{ option: OptionDto }> =>
        requestAdmin('/admin/toggle', { key, version }, options),
}
