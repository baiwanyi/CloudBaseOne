/**
 * 系统配置服务：封装公开批量读取与会话鉴权的管理端点调用。
 * 复用约定：走统一网关地址与 fetch，解析云函数六字段包络；管理端点携带 HttpOnly Cookie 与 CSRF Token。
 * 关键约束：公开端点不下发管理凭据；管理端点不持有任何管理密钥，仅凭会话 Cookie + CSRF 调用；secret 明文不落前端。
 */
import { API_BASE_URL } from '@apps/cloudbase'
import { OPTIONS_TENANT_ID, getCsrfToken } from '@apps/utils'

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

interface OptionsEnvelope<T> {
    ok: boolean
    data: T
    error: { code: string; message: string } | null
}

const DEFAULT_TIMEOUT_MS = 10_000

interface FetchOptionsOptions {
    signal?: AbortSignal
    timeoutMs?: number
}

/** 解析六字段包络：仅接受 ok=true，失败抛出带错误码的可识别异常 */
export function unwrapOptionsEnvelope<T>(body: unknown): T {
    if (!body || typeof body !== 'object') {
        throw new Error('配置响应格式错误：期望对象类型')
    }
    const envelope = body as OptionsEnvelope<T>
    if (envelope.ok !== true) {
        const code = envelope.error?.code ?? 'UNKNOWN'
        const message = envelope.error?.message ?? '配置请求失败'
        throw new Error(`配置请求失败[${code}]：${message}`)
    }
    return envelope.data
}

/** 批量读取公开白名单配置：非白名单与 secret 键由后端静默忽略 */
export async function fetchPublicOptions(
    keys: readonly string[],
    options?: FetchOptionsOptions,
): Promise<PublicOptionValues> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), options?.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    const externalSignal = options?.signal
    const combinedSignal = externalSignal && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([externalSignal, controller.signal])
        : (externalSignal ?? controller.signal)
    try {
        const response = await fetch(`${API_BASE_URL}/options/public/batch`, {
            method: 'POST',
            credentials: 'include',
            signal: combinedSignal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tenantId: OPTIONS_TENANT_ID, keys }),
        })
        if (!response.ok) throw new Error(`配置请求失败，状态码 ${response.status}`)
        if (!response.headers.get('content-type')?.includes('application/json')) {
            throw new Error('配置响应格式错误：返回非 JSON 内容')
        }
        return unwrapOptionsEnvelope<PublicOptionValues>(await response.json())
    } finally {
        clearTimeout(timeout)
    }
}

/** 管理端点通用请求：携带 HttpOnly Cookie 与 CSRF Token，解析六字段包络 */
async function requestAdmin<T>(
    path: string,
    body: Record<string, unknown>,
    options?: FetchOptionsOptions,
): Promise<T> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), options?.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    const externalSignal = options?.signal
    const combinedSignal = externalSignal && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([externalSignal, controller.signal])
        : (externalSignal ?? controller.signal)
    const csrf = getCsrfToken()
    try {
        const response = await fetch(`${API_BASE_URL}/options${path}`, {
            method: 'POST',
            credentials: 'include',
            signal: combinedSignal,
            headers: {
                'Content-Type': 'application/json',
                ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
            },
            body: JSON.stringify({ tenantId: OPTIONS_TENANT_ID, ...body }),
        })
        if (!response.ok) throw new Error(`配置请求失败，状态码 ${response.status}`)
        if (!response.headers.get('content-type')?.includes('application/json')) {
            throw new Error('配置响应格式错误：返回非 JSON 内容')
        }
        return unwrapOptionsEnvelope<T>(await response.json())
    } finally {
        clearTimeout(timeout)
    }
}

/** 管理端配置服务：全部经会话 Cookie + CSRF 鉴权，前端不持有任何管理密钥 */
export const optionsAdminService = {
    listGrouped: (options?: FetchOptionsOptions): Promise<{ groups: OptionGroupMap }> =>
        requestAdmin('/admin/list', {}, options),

    get: (key: string, options?: FetchOptionsOptions): Promise<{ key: string; value: string }> =>
        requestAdmin('/admin/get', { key }, options),

    create: (key: string, value: string, options?: FetchOptionsOptions): Promise<{ option: OptionDto }> =>
        requestAdmin('/admin/create', { key, value }, options),

    update: (key: string, value: string, version: number, options?: FetchOptionsOptions): Promise<{ option: OptionDto }> =>
        requestAdmin('/admin/update', { key, value, version }, options),

    remove: (key: string, options?: FetchOptionsOptions): Promise<{ key: string }> =>
        requestAdmin('/admin/delete', { key }, options),

    toggle: (key: string, version: number, options?: FetchOptionsOptions): Promise<{ option: OptionDto }> =>
        requestAdmin('/admin/toggle', { key, version }, options),
}
