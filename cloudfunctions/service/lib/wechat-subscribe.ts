/**
 * 微信小程序订阅消息发送器：管理 access_token 缓存与 subscribeMessage.send 调用。
 * 复用约定：凭据由 service 配置注入，HTTP 请求经全局 fetch（可注入）并带 5 秒超时中止。
 * 关键约束：access_token 仅存内存且不写日志；40001/42001 清缓存重试一次；失败只回归一原因，不抛出。
 */

const TOKEN_URL = 'https://api.weixin.qq.com/cgi-bin/token'
const SEND_URL = 'https://api.weixin.qq.com/cgi-bin/message/subscribe/send'
const REQUEST_TIMEOUT_MS = 5000
const EXPIRY_MARGIN_SECONDS = 300
const DEFAULT_EXPIRES_SECONDS = 7200
const TEMPLATE_VALUE_MAX_LENGTH = 500
const PAGE_MAX_LENGTH = 256
const TOKEN_INVALID_CODES: readonly unknown[] = [40001, 42001]
const USER_REFUSED_CODE = 43101

export interface WechatMiniCredentials {
    readonly appId: string
    readonly appSecret: string
}

export interface SubscriptionMessage {
    readonly openId: string
    readonly templateId: string
    readonly page: string | null
    readonly data: Readonly<Record<string, { readonly value: string }>>
}

export interface SubscriptionSendResult {
    readonly ok: boolean
    readonly reason: string | null
}

export interface SubscriptionSender {
    send(message: SubscriptionMessage): Promise<SubscriptionSendResult>
}

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function clip(value: string, maxLength: number): string {
    return value.length > maxLength ? value.slice(0, maxLength) : value
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
    try {
        const payload: unknown = await response.json()
        return isPlainRecord(payload) ? payload : null
    } catch {
        return null
    }
}

function readErrorText(body: Record<string, unknown> | null): string {
    if (body === null) return '未知错误'
    const errcode = body['errcode']
    const errmsg = typeof body['errmsg'] === 'string' ? clip(body['errmsg'], 120) : ''
    const code = typeof errcode === 'number' || typeof errcode === 'string' ? String(errcode) : '未知错误'
    return errmsg.length > 0 ? `${code} ${errmsg}` : code
}

function toTemplateValue(raw: unknown): string | null {
    if (typeof raw === 'string') return clip(raw, TEMPLATE_VALUE_MAX_LENGTH)
    if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw)
    if (isPlainRecord(raw) && typeof raw['value'] === 'string') return clip(raw['value'], TEMPLATE_VALUE_MAX_LENGTH)
    return null
}

/** 把业务载荷转为微信模板数据：优先读取 payload.data 对象，否则取顶层标量（忽略 page/data） */
export function buildSubscribeMessageData(payload: Record<string, unknown>): Record<string, { value: string }> {
    const nested = payload['data']
    const source: Record<string, unknown> = isPlainRecord(nested)
        ? nested
        : Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'page' && key !== 'data'))
    const data: Record<string, { value: string }> = {}
    for (const [key, raw] of Object.entries(source)) {
        const value = toTemplateValue(raw)
        if (value !== null) data[key] = { value }
    }
    return data
}

/** 提取订阅消息跳转页面路径：仅接受无空白的普通路径，否则忽略 */
export function extractSubscribePage(payload: Record<string, unknown>): string | null {
    const page = payload['page']
    if (typeof page !== 'string') return null
    if (page.length === 0 || page.length > PAGE_MAX_LENGTH || /\s/u.test(page)) return null
    return page
}

class WechatRequestError extends Error {}

export function createWechatSubscriptionSender(
    credentials: WechatMiniCredentials,
    fetcher: Fetcher = globalThis.fetch,
): SubscriptionSender {
    let cachedToken: { readonly value: string; readonly expiresAt: number } | null = null
    let pendingToken: Promise<string> | null = null

    const requestWithTimeout = async (url: string, init?: RequestInit): Promise<Response> => {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
        try {
            return await fetcher(url, { ...init, signal: controller.signal })
        } catch (error) {
            if (error instanceof Error && error.name === 'AbortError') {
                throw new WechatRequestError('订阅消息通道请求超时')
            }
            throw new WechatRequestError('订阅消息通道请求失败')
        } finally {
            clearTimeout(timer)
        }
    }

    const fetchToken = async (): Promise<string> => {
        const query = new URLSearchParams({
            grant_type: 'client_credential',
            appid: credentials.appId,
            secret: credentials.appSecret,
        })
        const response = await requestWithTimeout(`${TOKEN_URL}?${query.toString()}`)
        const body = await readJson(response)
        const token = body?.['access_token']
        if (body === null || typeof token !== 'string' || token.length === 0) {
            throw new WechatRequestError(`微信凭证获取失败（${readErrorText(body)}）`)
        }
        const expiresInRaw = body['expires_in']
        const expiresIn =
            typeof expiresInRaw === 'number' && expiresInRaw > EXPIRY_MARGIN_SECONDS
                ? expiresInRaw
                : DEFAULT_EXPIRES_SECONDS
        const ttl = Math.max(60, expiresIn - EXPIRY_MARGIN_SECONDS)
        cachedToken = { value: token, expiresAt: Date.now() + ttl * 1000 }
        return token
    }

    const getAccessToken = async (forceRefresh: boolean): Promise<string> => {
        if (!forceRefresh && cachedToken !== null && cachedToken.expiresAt > Date.now()) return cachedToken.value
        if (pendingToken !== null) return pendingToken
        pendingToken = fetchToken().finally(() => {
            pendingToken = null
        })
        return pendingToken
    }

    const sendOnce = async (
        message: SubscriptionMessage,
        forceRefresh: boolean,
    ): Promise<Record<string, unknown> | null> => {
        const token = await getAccessToken(forceRefresh)
        const response = await requestWithTimeout(`${SEND_URL}?access_token=${encodeURIComponent(token)}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                touser: message.openId,
                template_id: message.templateId,
                ...(message.page === null ? {} : { page: message.page }),
                data: message.data,
            }),
        })
        return readJson(response)
    }

    return {
        async send(message: SubscriptionMessage): Promise<SubscriptionSendResult> {
            try {
                let body = await sendOnce(message, false)
                const errcode = body?.['errcode']
                if (TOKEN_INVALID_CODES.includes(errcode)) {
                    cachedToken = null
                    body = await sendOnce(message, true)
                }
                if (body === null) return { ok: false, reason: '微信接口响应异常' }
                if (body['errcode'] === 0) return { ok: true, reason: null }
                if (body['errcode'] === USER_REFUSED_CODE) return { ok: false, reason: '用户未订阅或已拒收消息' }
                return { ok: false, reason: `微信接口返回错误（${readErrorText(body)}）` }
            } catch (error) {
                return {
                    ok: false,
                    reason: error instanceof WechatRequestError ? error.message : '订阅消息通道请求失败',
                }
            }
        },
    }
}
