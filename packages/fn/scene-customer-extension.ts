/**
 * 基座场景客户扩展桩：基座仓与纯基座构建不启用微信登录码换取与场景客户校验能力。
 * 复用约定：与业务项目 modules/mall/shared/cloudbase/scene-customer.ts 导出同名符号，供基座 auth 终端登录路由调用。
 * 关键约束：默认实现一律抛出 503 业务能力未启用，不发起微信接口请求；业务项目由 @business-scene-customer 覆盖本文件。
 */
export interface WechatMiniCredentials {
    readonly appId: string
    readonly appSecret: string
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

export async function exchangeWxLoginCode(
    _loginCode: string,
    _credentials: WechatMiniCredentials,
    _fetcher: (input: string, init?: RequestInit) => Promise<Response> = globalThis.fetch,
): Promise<string> {
    throw new SceneCustomerError(503, 'BUSINESS_CAPABILITY_UNAVAILABLE', '微信登录能力由业务项目提供')
}
