/**
 * 小程序顾客态身份校验：以 wx.login code 换 openid 并核验一次性 scene_token 与租户绑定关系。
 * 复用约定：各云函数通过 RdbService 调用 public.scene_token_verify，微信凭据由各函数配置注入。
 * 关键约束：不信任客户端传入的 tenant_id/customer_id；凭据缺失或令牌无效抛明确业务错误，不构造匿名身份。
 */
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { readEnvString, type CloudBaseAppConfig } from './config'

const JSCODE2SESSION_URL = 'https://api.weixin.qq.com/sns/jscode2session'
const REQUEST_TIMEOUT_MS = 5000

export interface WechatMiniCredentials {
    readonly appId: string
    readonly appSecret: string
}

export interface SceneCustomerInput {
    readonly tenantId: number
    readonly sceneToken: string
    readonly wxLoginCode: string
}

export interface SceneCustomerContext {
    readonly tenantId: number
    readonly customerId: number
    readonly sceneCode: string
    readonly openid: string
}

export interface SceneCustomerRpcCaller {
    rpc<TData>(fn: string, args: Record<string, unknown>): PromiseLike<{
        data: TData | null
        error: { message: string } | null
    }>
}

export class SceneCustomerError extends Error {
    readonly status: number
    readonly code: string

    constructor(status: number, code: string, message: string) {
        super(message)
        this.name = 'SceneCustomerError'
        this.status = status
        this.code = code
    }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function exchangeWxLoginCode(
    loginCode: string,
    credentials: WechatMiniCredentials,
    fetcher: (input: string, init?: RequestInit) => Promise<Response>,
): Promise<string> {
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
        if (!isPlainRecord(payload)) throw new SceneCustomerError(502, 'WECHAT_LOGIN_FAILED', '微信登录响应异常')
        if (payload['errcode'] !== undefined && payload['errcode'] !== 0) {
            throw new SceneCustomerError(401, 'WECHAT_LOGIN_INVALID', '微信登录凭证无效或已过期')
        }
        const openid = payload['openid']
        if (typeof openid !== 'string' || openid.length === 0) {
            throw new SceneCustomerError(502, 'WECHAT_LOGIN_FAILED', '微信未返回 openid')
        }
        return openid
    } catch (error) {
        if (error instanceof SceneCustomerError) throw error
        throw new SceneCustomerError(502, 'WECHAT_LOGIN_UNAVAILABLE', '微信登录服务暂不可用')
    } finally {
        clearTimeout(timer)
    }
}

/** 校验顾客态会话：返回服务端推导的 tenantId/customerId，供各云函数强制归属过滤 */
export async function verifySceneCustomer(
    input: SceneCustomerInput,
    credentials: WechatMiniCredentials | null,
    rdb: SceneCustomerRpcCaller,
    fetcher: (input: string, init?: RequestInit) => Promise<Response> = globalThis.fetch,
): Promise<SceneCustomerContext> {
    if (input.tenantId <= 0 || !/^[a-f0-9]{64}$/u.test(input.sceneToken) || input.wxLoginCode.length === 0) {
        throw new SceneCustomerError(401, 'SCENE_TOKEN_INVALID', '场景令牌或登录态无效')
    }
    if (credentials === null) {
        throw new SceneCustomerError(503, 'WECHAT_CREDENTIALS_MISSING', '微信登录凭据未配置')
    }
    const openid = await exchangeWxLoginCode(input.wxLoginCode, credentials, fetcher)
    const response = await rdb.rpc<unknown>('scene_token_verify', {
        p_tenant_id: input.tenantId,
        p_scene_token: input.sceneToken,
        p_openid: openid,
    })
    if (response.error !== null || !isPlainRecord(response.data)) {
        throw new SceneCustomerError(401, 'SCENE_TOKEN_INVALID', '场景令牌无效或已过期，请重新扫码')
    }
    const customerId = response.data['customerId']
    const sceneCode = response.data['sceneCode']
    if (typeof customerId !== 'number' || typeof sceneCode !== 'string') {
        throw new SceneCustomerError(401, 'SCENE_TOKEN_INVALID', '场景令牌无效或已过期，请重新扫码')
    }
    return { tenantId: input.tenantId, customerId, sceneCode, openid }
}

export type SceneCustomerVerifier = (input: SceneCustomerInput) => Promise<SceneCustomerContext>

/** 构造各云函数共用的懒加载顾客态校验器：RdbService 首次调用时初始化，凭据仅从环境变量读取 */
export function createLazySceneCustomerVerifier(config: CloudBaseAppConfig): SceneCustomerVerifier {
    let rdb: RdbService | null = null
    return (input): Promise<SceneCustomerContext> => {
        if (rdb === null) {
            const app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                accessKey: config.accessKey ?? '',
                endPointMode: 'GATEWAY',
            })
            rdb = new RdbService(app)
        }
        const credentials = readWechatMiniCredentials()
        return verifySceneCustomer(input, credentials, rdb)
    }
}

function readWechatMiniCredentials(): WechatMiniCredentials | null {
    const appId = readEnvString('WECHAT_MINI_APP_ID')
    const appSecret = readEnvString('WECHAT_MINI_APP_SECRET')
    return appId !== null && appSecret !== null ? { appId, appSecret } : null
}
