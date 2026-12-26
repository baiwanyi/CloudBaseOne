/**
 * 前端 HTTP 请求内核：基于 fetch 提供超时、重试、取消、认证头注入与 401 恢复。
 * 复用约定：网关地址、认证头读取与响应解包经配置注入，本模块不绑定任何应用常量；
 * 与 api-response 同属 @packages/http，由应用 utils 层统一暴露。
 * 关键约束：请求路径必须为以 / 开头的同源相对路径；4xx 不重试；401 恢复成功只重试一次。
 */

/** 请求选项：在 RequestInit 之上补充超时与重试控制 */
export interface RequestOptions extends RequestInit {
    timeout?: number
    retryCount?: number
    retryDelay?: number
    /** 跳过 401 恢复链，供恢复流程内部调用登出等接口避免自等待 */
    isRecoverySkipped?: boolean
}

/** 401 恢复回调：返回 true 表示会话已重建、可幂等重试原请求 */
export type UnauthorizedRecovery = () => Promise<boolean>

/** 请求客户端配置：由应用注入环境相关能力 */
export interface HttpClientConfig {
    readonly baseUrl: string
    /** 读取需附加到请求的认证头（如 Authorization: Bearer <token>） */
    readonly getAuthHeaders?: () => Promise<Record<string, string>>
    readonly unwrap: <T>(body: unknown) => T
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

/** 按 requestId 管理在途请求的客户端 */
export interface ApiClient {
    request: <T>(url: string, options?: RequestOptions & { requestId?: string }) => Promise<T>
    cancelRequest: (requestId: string) => boolean
    cancelAllRequests: () => number
}

/** 请求客户端：统一入口、二进制下载与取消能力 */
export interface HttpClient {
    request: <T>(url: string, options?: RequestOptions) => Promise<T>
    requestBlob: (url: string, options?: RequestOptions) => Promise<Blob>
    createApiClient: () => ApiClient
    registerUnauthorizedRecovery: (handler: UnauthorizedRecovery) => void
}

const hasInvalidPathChar = (url: string): boolean =>
    Array.from(url).some((ch) => {
        const code = ch.codePointAt(0) ?? 0
        return ch === '\\' || code <= 0x1f || code === 0x7f
    })

const assertValidPath = (url: string): void => {
    if (!url || !url.startsWith('/') || hasInvalidPathChar(url)) {
        throw new Error(`非法的请求路径: ${url}`)
    }
}

const buildHeaders = (customHeaders: HeadersInit | undefined, body: BodyInit | null | undefined): Headers => {
    const headers = new Headers(customHeaders)
    if (!(body instanceof FormData) && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json')
    }
    return headers
}

const buildErrorFromResponse = async (res: Response, prefix: string): Promise<Error> => {
    let message = `${prefix}，状态码 ${res.status}`
    if (res.headers.get('content-type')?.includes('application/json')) {
        const data = (await res.json()) as { message?: string }
        if (data.message) message = data.message
    }
    return new RequestStatusError(res.status, message)
}

const waitForRetryDelay = (delayMs: number, signal?: AbortSignal): Promise<void> =>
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

const buildSignal = (externalSignal: AbortSignal | null | undefined, timeoutMs: number): AbortSignal => {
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

/** 创建请求客户端：环境相关能力全部由配置注入，便于跨项目复用 */
export function createHttpClient(config: HttpClientConfig): HttpClient {
    const { baseUrl, getAuthHeaders, unwrap } = config
    const attachAuthHeaders = async (headers: Headers): Promise<void> => {
        if (getAuthHeaders === undefined) return
        try {
            const extra = await getAuthHeaders()
            Object.entries(extra).forEach(([key, value]) => {
                if (value.length > 0 && !headers.has(key)) headers.set(key, value)
            })
        } catch {
            // 令牌读取失败不阻断请求，由服务端 401 与恢复链统一处理
        }
    }
    let unauthorizedRecovery: UnauthorizedRecovery | null = null
    let recoveryPromise: Promise<boolean> | null = null

    /** 并发 401 共用同一次恢复探测，避免多请求重复踢出会话 */
    const recoverOnce = async (): Promise<boolean> => {
        if (unauthorizedRecovery === null) return false
        if (recoveryPromise === null) {
            recoveryPromise = unauthorizedRecovery().finally(() => {
                recoveryPromise = null
            })
        }
        return recoveryPromise
    }

    const rawRequest = async <T>(url: string, options?: RequestOptions): Promise<T> => {
        assertValidPath(url)
        const {
            headers: customHeaders,
            timeout = 10000,
            retryCount = 0,
            retryDelay = 1000,
            isRecoverySkipped = false,
            signal,
            ...restOptions
        } = options ?? {}
        const abortSignal = buildSignal(signal, timeout)

        const send = async (): Promise<T> => {
            const headers = buildHeaders(customHeaders, restOptions.body ?? null)
            await attachAuthHeaders(headers)
            const res = await fetch(`${baseUrl}${url}`, {
                ...restOptions,
                signal: abortSignal,
                credentials: 'include',
                headers,
            })
            if (!res.ok) throw await buildErrorFromResponse(res, '请求失败')
            if (res.status === 204) {
                const empty: unknown = undefined
                return empty as T
            }
            if (!res.headers.get('content-type')?.includes('application/json')) {
                throw new Error(`响应格式错误: ${url} 返回非 JSON 内容`)
            }
            return unwrap<T>((await res.json()) as unknown)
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
                if (err instanceof RequestStatusError && err.status === 401 && !isRecoverySkipped) {
                    const isRecovered = await recoverOnce()
                    if (isRecovered) return await send()
                    throw err
                }
                // 其余 4xx 属客户端错误，重试不会改变结果，直接抛出
                if (err instanceof RequestStatusError && err.status >= 400 && err.status < 500) throw err
                if (attempt === retryCount) throw err
            }
        }
        throw new Error(signal?.aborted ? '请求已取消' : '请求失败')
    }

    const request = <T>(url: string, options?: RequestOptions): Promise<T> => rawRequest<T>(url, options)

    const requestBlob = async (url: string, options?: RequestOptions): Promise<Blob> => {
        assertValidPath(url)
        const { headers, timeout = 30000, signal, ...restOptions } = options ?? {}
        const requestHeaders = buildHeaders(headers, restOptions.body ?? null)
        await attachAuthHeaders(requestHeaders)
        const res = await fetch(`${baseUrl}${url}`, {
            ...restOptions,
            signal: buildSignal(signal, timeout),
            credentials: 'include',
            headers: requestHeaders,
        })
        if (!res.ok) throw await buildErrorFromResponse(res, '下载失败')
        return res.blob()
    }

    const createApiClient = (): ApiClient => {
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
            return request<T>(url, { ...requestOptions, signal: controller.signal }).finally(() => {
                if (controllers.get(requestId) === controller) controllers.delete(requestId)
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

    return {
        request,
        requestBlob,
        createApiClient,
        registerUnauthorizedRecovery: (handler: UnauthorizedRecovery): void => {
            unauthorizedRecovery = handler
        },
    }
}
