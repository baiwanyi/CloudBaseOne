/**
 * 系统配置服务：封装公开白名单配置的批量读取端点。
 * 复用约定：走统一网关地址与 fetch，解析云函数六字段包络；调用方只拿到纯数据或可识别错误。
 * 关键约束：仅访问 public 端点，不下发任何管理凭据；secret 值不参与公开读取；请求带超时与取消信号。
 */
import { API_BASE_URL } from '@apps/cloudbase'
import { OPTIONS_TENANT_ID } from '@apps/utils'

export type PublicOptionValues = Record<string, string | null>

interface OptionsEnvelope<T> {
    ok: boolean
    data: T
    error: { code: string; message: string } | null
}

const DEFAULT_TIMEOUT_MS = 10_000

interface FetchPublicOptionsOptions {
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
    options?: FetchPublicOptionsOptions,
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
