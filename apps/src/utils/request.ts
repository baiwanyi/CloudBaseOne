/**
 * 统一请求工具：基于 fetch 提供超时、重试、取消与响应解包。
 * 复用约定：凭据由 HttpOnly Cookie 自动携带，写操作附加 X-CSRF-Token。
 * 关键约束：请求路径必须为以 / 开头的同源相对路径；4xx 错误不进入重试。
 */
import { API_BASE_URL } from '@apps/cloudbase'
import { unwrapApiResponse } from './api-response'
import { getCsrfToken } from './token-store'

interface RequestOptions extends RequestInit {
    timeout?: number
    retryCount?: number
    retryDelay?: number
}

const hasInvalidPathChar = (url: string): boolean =>
    Array.from(url).some((ch) => {
        const code = ch.codePointAt(0) ?? 0
        return ch === '\\' || code <= 0x1f || code === 0x7f
    })

const buildCsrfHeader = (method: string): Record<string, string> => {
    const upper = method.toUpperCase()
    if (upper === 'GET' || upper === 'HEAD') return {}
    const csrf = getCsrfToken()
    return csrf ? { 'X-CSRF-Token': csrf } : {}
}

const buildErrorFromResponse = async (
    res: Response,
    prefix: string,
): Promise<Error> => {
    let message = `${prefix}，状态码 ${res.status}`
    if (res.headers.get('content-type')?.includes('application/json')) {
        const data = (await res.json()) as { message?: string }
        if (data.message) message = data.message
    }
    return new Error(message)
}

const waitForRetryDelay = (
    delayMs: number,
    signal?: AbortSignal,
): Promise<void> =>
    new Promise((resolve) => {
        if (signal?.aborted) {
            resolve()
            return
        }
        const onAbort = (): void => {
            if (timer) clearTimeout(timer)
            resolve()
        }
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort)
            resolve()
        }, delayMs)
        signal?.addEventListener('abort', onAbort, { once: true })
    })

const buildSignal = (
    externalSignal: AbortSignal | null | undefined,
    timeoutMs: number,
): AbortSignal => {
    const timeoutSignal = AbortSignal.timeout(timeoutMs)
    if (!externalSignal) return timeoutSignal
    if (typeof AbortSignal.any === 'function') {
        return AbortSignal.any([externalSignal, timeoutSignal])
    }
    const controller = new AbortController()
    const abort = (): void => controller.abort()
    if (externalSignal.aborted) controller.abort()
    else {
        externalSignal.addEventListener('abort', abort, { once: true })
        timeoutSignal.addEventListener('abort', abort, { once: true })
    }
    return controller.signal
}

const buildHeaders = (
    method: string | undefined,
    customHeaders: HeadersInit | undefined,
    body: BodyInit | null | undefined,
): Headers => {
    const headers = new Headers(customHeaders)
    if (!(body instanceof FormData) && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json')
    }
    Object.entries(buildCsrfHeader(method ?? 'GET')).forEach(([key, value]) => {
        headers.set(key, value)
    })
    return headers
}

const assertValidPath = (url: string): void => {
    if (!url || !url.startsWith('/') || hasInvalidPathChar(url)) {
        throw new Error(`非法的请求路径: ${url}`)
    }
}

async function rawRequest<T>(
    url: string,
    options?: RequestOptions,
): Promise<T> {
    assertValidPath(url)
    const {
        headers: customHeaders,
        timeout = 10000,
        retryCount = 0,
        retryDelay = 1000,
        signal,
        ...restOptions
    } = options ?? {}
    const abortSignal = buildSignal(signal, timeout)

    for (let attempt = 0; attempt <= retryCount; attempt++) {
        if (attempt > 0) {
            if (signal?.aborted) break
            await waitForRetryDelay(retryDelay * attempt, signal ?? undefined)
            if (signal?.aborted) break
        }
        try {
            const res = await fetch(`${API_BASE_URL}${url}`, {
                ...restOptions,
                signal: abortSignal,
                credentials: 'include',
                headers: buildHeaders(
                    restOptions.method,
                    customHeaders,
                    restOptions.body ?? null,
                ),
            })
            if (!res.ok) {
                throw await buildErrorFromResponse(res, '请求失败')
            }
            if (res.status === 204) {
                const empty: unknown = undefined
                return empty as T
            }
            if (!res.headers.get('content-type')?.includes('application/json')) {
                throw new Error(`响应格式错误: ${url} 返回非 JSON 内容`)
            }
            return unwrapApiResponse<T>((await res.json()) as unknown)
        } catch (err) {
            if (signal?.aborted) throw err
            if (attempt === retryCount) throw err
        }
    }
    throw new Error(signal?.aborted ? '请求已取消' : '请求失败')
}

/** 发起统一请求并解包响应体 */
export function request<T>(
    url: string,
    options?: RequestOptions,
): Promise<T> {
    return rawRequest<T>(url, options)
}

/** 下载二进制附件，返回原始 Blob */
export async function requestBlob(
    url: string,
    options?: RequestOptions,
): Promise<Blob> {
    assertValidPath(url)
    const { headers, timeout = 30000, signal, ...restOptions } = options ?? {}
    const res = await fetch(`${API_BASE_URL}${url}`, {
        ...restOptions,
        signal: buildSignal(signal, timeout),
        credentials: 'include',
        headers: buildHeaders(
            restOptions.method,
            headers,
            restOptions.body ?? null,
        ),
    })
    if (!res.ok) throw await buildErrorFromResponse(res, '下载失败')
    return res.blob()
}

/** 按 requestId 管理在途请求，同 ID 新请求会取消旧请求 */
export function createApiClient() {
    const controllers = new Map<string, AbortController>()

    const requestWithId = <T>(
        url: string,
        options?: RequestOptions & { requestId?: string },
    ): Promise<T> => {
        const { requestId, ...requestOptions } = options ?? {}
        if (!requestId) return request<T>(url, requestOptions)
        controllers.get(requestId)?.abort()
        const controller = new AbortController()
        controllers.set(requestId, controller)
        return request<T>(url, {
            ...requestOptions,
            signal: controller.signal,
        }).finally(() => {
            if (controllers.get(requestId) === controller) {
                controllers.delete(requestId)
            }
        })
    }

    return {
        request: requestWithId,
        cancelRequest: (requestId: string): boolean => {
            const controller = controllers.get(requestId)
            if (!controller) return false
            controller.abort()
            controllers.delete(requestId)
            return true
        },
        cancelAllRequests: (): number => {
            const count = controllers.size
            controllers.forEach((controller) => controller.abort())
            controllers.clear()
            return count
        },
    }
}
