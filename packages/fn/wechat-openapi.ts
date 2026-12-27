/**
 * 微信小程序云调用服务端代理：集中管理 access_token 缓存并调用微信开放接口。
 * 复用约定：凭据由服务函数配置注入，fetcher 可注入测试，请求带 5 秒超时中止。
 * 关键约束：access_token 仅存内存且不写日志；凭据缺失返回明确 503；错误码 40001/42001 清缓存重试一次。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import type { WechatMiniCredentials } from './scene-customer'

const TOKEN_URL = 'https://api.weixin.qq.com/cgi-bin/token'
const API_BASE = 'https://api.weixin.qq.com'
const REQUEST_TIMEOUT_MS = 5000
const EXPIRY_MARGIN_SECONDS = 300
const TOKEN_INVALID_CODES: readonly number[] = [40001, 42001]

export class WechatOpenApiError extends Error {
    readonly status: number
    readonly code: string

    constructor(status: number, code: string, message: string) {
        super(message)
        this.name = 'WechatOpenApiError'
        this.status = status
        this.code = code
    }
}

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

export interface WechatOpenApiClient {
    getAccessToken(): Promise<string>
    callApi(path: string, payload: Record<string, unknown>): Promise<Record<string, unknown>>
    getMiniProgramCode(scene: string, page?: string): Promise<string>
}

export function createWechatOpenApiClient(
    credentials: WechatMiniCredentials | null,
    fetcher: Fetcher = globalThis.fetch,
): WechatOpenApiClient {
    let cached: { readonly value: string; readonly expiresAt: number } | null = null
    let pending: Promise<string> | null = null

    const request = async (url: string, init?: RequestInit): Promise<Record<string, unknown>> => {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
        try {
            const response = await fetcher(url, { ...init, signal: controller.signal })
            const body: unknown = await response.json()
            if (!isRecord(body)) throw new WechatOpenApiError(502, 'WECHAT_API_INVALID', '微信接口响应异常')
            return body
        } catch (error) {
            if (error instanceof WechatOpenApiError) throw error
            throw new WechatOpenApiError(502, 'WECHAT_API_UNAVAILABLE', '微信接口请求超时或失败')
        } finally {
            clearTimeout(timer)
        }
    }

    const requireCredentials = (): WechatMiniCredentials => {
        if (credentials === null) {
            throw new WechatOpenApiError(503, 'WECHAT_CREDENTIALS_MISSING', '微信接口凭据未配置')
        }
        return credentials
    }

    const fetchToken = async (): Promise<string> => {
        const creds = requireCredentials()
        const query = new URLSearchParams({
            grant_type: 'client_credential',
            appid: creds.appId,
            secret: creds.appSecret,
        })
        const body = await request(`${TOKEN_URL}?${query.toString()}`)
        const token = body['access_token']
        const expiresIn = body['expires_in']
        if (typeof token !== 'string' || token.length === 0) {
            const errcode = typeof body['errcode'] === 'number' ? body['errcode'] : 'UNKNOWN'
            throw new WechatOpenApiError(502, 'WECHAT_TOKEN_FAILED', `微信 access_token 获取失败（${errcode}）`)
        }
        const ttl = typeof expiresIn === 'number' ? Math.max(60, expiresIn - EXPIRY_MARGIN_SECONDS) : 5400
        cached = { value: token, expiresAt: Date.now() + ttl * 1000 }
        return token
    }

    const getAccessToken = async (): Promise<string> => {
        if (cached !== null && cached.expiresAt > Date.now()) return cached.value
        if (pending === null) {
            pending = fetchToken().finally(() => {
                pending = null
            })
        }
        return pending
    }

    const callApi = async (path: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> => {
        requireCredentials()
        const token = await getAccessToken()
        const callOnce = async (accessToken: string): Promise<Record<string, unknown>> =>
            request(`${API_BASE}${path}?access_token=${encodeURIComponent(accessToken)}`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(payload),
            })
        let body = await callOnce(token)
        const errcode = body['errcode']
        if (typeof errcode === 'number' && TOKEN_INVALID_CODES.includes(errcode)) {
            cached = null
            body = await callOnce(await getAccessToken())
        }
        if (body['errcode'] !== undefined && body['errcode'] !== 0) {
            const code = typeof body['errcode'] === 'number' ? `WECHAT_${body['errcode']}` : 'WECHAT_API_ERROR'
            throw new WechatOpenApiError(400, code, '微信接口调用失败')
        }
        return body
    }

    return {
        getAccessToken,
        callApi,
        async getMiniProgramCode(scene, page) {
            const body = await callApi('/wxa/getwxacodeunlimit', {
                scene,
                ...(page ? { page } : {}),
                check_path: false,
            })
            if (typeof body.buffer !== 'string' || body.buffer.length === 0) {
                throw new WechatOpenApiError(502, 'WECHAT_CODE_EMPTY', '小程序码生成失败')
            }
            return body.buffer
        },
    }
}
