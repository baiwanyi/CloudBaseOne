/**
 * 物流函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：CIDR 与密钥校验委托 @packages/fn，Bearer 身份解析委托 @packages/fn。
 * 关键约束：不打印任何密钥；CIDR 白名单与回调验签 token 可选，不带默认凭据运行。
 */
import { readCidrs, readEnvString } from '@packages/fn'

export interface LogisticsFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    /** SDK 凭证字段：与 apiKey 同值，供 createLogSink 与 RDB 使用 */
    readonly accessKey: string
    readonly allowedCidrs: readonly string[] | null
    /** 物流回调验签 token；未配置或过短时回调端点返回 503 */
    readonly callbackToken: string | null
}

let cachedConfig: LogisticsFunctionConfig | null = null

export function getConfig(): LogisticsFunctionConfig {
    if (cachedConfig !== null) return cachedConfig
    const envId = readEnvString('CLOUDBASE_ENV_ID')
    if (envId === null) throw new Error('缺少 CLOUDBASE_ENV_ID')
    const apiKey = readEnvString('CLOUDBASE_APIKEY')
    if (apiKey === null) throw new Error('缺少 CLOUDBASE_APIKEY')
    cachedConfig = {
        envId,
        region: readEnvString('CLOUDBASE_REGION'),
        apiKey,
        accessKey: apiKey,
        allowedCidrs: readCidrs('LOGISTICS_ALLOWED_CIDRS'),
        callbackToken: readEnvString('WECHAT_LOGISTICS_CALLBACK_TOKEN'),
    }
    return cachedConfig
}

export function resetConfigForTest(): void {
    cachedConfig = null
}
