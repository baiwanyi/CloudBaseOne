/**
 * 场景值分销与接龙收款函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：CIDR 与密钥校验委托 @packages/fn，Bearer 身份解析委托 @packages/fn。
 * 关键约束：不打印任何密钥；CIDR 白名单可选，不带默认凭据运行。
 */
import { readCidrs, readEnvString } from '@packages/fn'

export interface SceneFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    /** SDK 凭证字段：与 apiKey 同值，供 createLogSink 与 RDB 使用 */
    readonly accessKey: string
    readonly allowedCidrs: readonly string[] | null
    readonly wechatMiniAppId: string | null
    readonly wechatMiniAppSecret: string | null
}

let cachedConfig: SceneFunctionConfig | null = null

export function getConfig(): SceneFunctionConfig {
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
        allowedCidrs: readCidrs('SCENE_ALLOWED_CIDRS'),
        wechatMiniAppId: readEnvString('WECHAT_MINI_APP_ID'),
        wechatMiniAppSecret: readEnvString('WECHAT_MINI_APP_SECRET'),
    }
    return cachedConfig
}

export function resetConfigForTest(): void {
    cachedConfig = null
}
