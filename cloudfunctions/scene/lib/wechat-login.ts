/**
 * 微信小程序服务端登录：以 wx.login code 调用 jscode2session 换取 openid。
 * 复用约定：凭据来自 scene 函数配置，HTTP 调用可注入 fetcher 并带 5 秒超时中止。
 * 关键约束：凭据与 openid 不写日志；无凭据或微信返回错误均抛明确业务错误，不构造匿名身份。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'

const JSCODE2SESSION_URL = 'https://api.weixin.qq.com/sns/jscode2session'
const REQUEST_TIMEOUT_MS = 5000

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

export interface WechatLoginCredentials {
    readonly appId: string
    readonly appSecret: string
}

export interface WechatLoginResult {
    readonly openid: string
    readonly unionid: string | null
}

export class WechatLoginError extends Error {
    readonly status: number
    readonly code: string

    constructor(status: number, code: string, message: string) {
        super(message)
        this.name = 'WechatLoginError'
        this.status = status
        this.code = code
    }
}

export async function exchangeWxLoginCode(
    loginCode: string,
    credentials: WechatLoginCredentials,
    fetcher: Fetcher = globalThis.fetch,
): Promise<WechatLoginResult> {
    const query = new URLSearchParams({
        appid: credentials.appId,
        secret: credentials.appSecret,
        js_code: loginCode,
        grant_type: 'authorization_code',
    })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
        const response = await fetcher(`${JSCODE2SESSION_URL}?${query.toString()}`, { signal: controller.signal })
        const payload: unknown = await response.json()
        if (!isRecord(payload)) throw new WechatLoginError(502, 'WECHAT_LOGIN_FAILED', '微信登录响应异常')
        if (payload['errcode'] !== undefined && payload['errcode'] !== 0) {
            throw new WechatLoginError(401, 'WECHAT_LOGIN_INVALID', '微信登录凭证无效或已过期')
        }
        const openid = payload['openid']
        if (typeof openid !== 'string' || openid.length === 0) {
            throw new WechatLoginError(502, 'WECHAT_LOGIN_FAILED', '微信未返回 openid')
        }
        const unionid = payload['unionid']
        return { openid, unionid: typeof unionid === 'string' && unionid.length > 0 ? unionid : null }
    } catch (error) {
        if (error instanceof WechatLoginError) throw error
        throw new WechatLoginError(502, 'WECHAT_LOGIN_UNAVAILABLE', '微信登录服务暂不可用')
    } finally {
        clearTimeout(timer)
    }
}
