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

/** 携带 HTTP 状态的请求错误：供 401 恢复逻辑识别 */
export class RequestStatusError extends Error {
    readonly status: number

    constructor(status: number, message: string) {
        super(message)
        this.name = 'RequestStatusError'
        this.status = status
    }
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
    return new RequestStatusError(res.status, message)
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

/** 401 恢复回调：返回 true 表示会话已重建、可幂等重试原请求 */
type UnauthorizedRecovery = () => Promise<boolean>

let unauthorizedRecovery: UnauthorizedRecovery | null = null
let recoveryPromise: Promise<boolean> | null = null

/** 注册 401 恢复回调；未注册时 401 按普通错误抛出 */
export function registerUnauthorizedRecovery(handler: UnauthorizedRecovery): void {
    unauthorizedRecovery = handler
}

/** 并发 401 共用同一次恢复探测，避免多请求重复踢出会话 */
async function recoverOnce(): Promise<boolean> {
    if (unauthorizedRecovery === null) return false
    if (recoveryPromise === null) {
        recoveryPromise = unauthorizedRecovery().finally(() => {
            recoveryPromise = null
        })
    }
    return recoveryPromise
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

    /** 单次请求与解包；401 由外层恢复重试处理 */
    const send = async (): Promise<T> => {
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
        if (!res.ok) throw await buildErrorFromResponse(res, '请求失败')
        if (res.status === 204) {
            const empty: unknown = undefined
            return empty as T
        }
        if (!res.headers.get('content-type')?.includes('application/json')) {
            throw new Error(`响应格式错误: ${url} 返回非 JSON 内容`)
        }
        return unwrapApiResponse<T>((await res.json()) as unknown)
    }

    for (let attempt = 0; attempt <= retryCount; attempt++) {
        if (attempt > 0) {
            if (signal?.aborted) break
            await waitForRetryDelay(retryDelay * attempt, signal ?? undefined)
            if (signal?.aborted) break
        }
        try {
            return await send()
        } catch (err) {
            if (signal?.aborted) throw err
            // 401 恢复成功只重试一次；重试仍失败的错误会直接抛出，不会再次进入本分支
            if (err instanceof RequestStatusError && err.status === 401) {
                const isRecovered = await recoverOnce()
                if (isRecovered) return await send()
                throw err
            }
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
