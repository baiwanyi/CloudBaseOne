/**
 * 内容函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：CIDR 与密钥校验委托 @packages/fn，Bearer 身份解析委托 @packages/fn。
 * 关键约束：不打印任何密钥；CIDR 白名单可选，不带默认凭据运行。
 */
import { readCidrs, readEnvString, readStorageBucket } from '@packages/fn'

export interface ContentFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    /** SDK 凭证字段：与 apiKey 同值，供 createLazyApp / createLogSink 使用 */
    readonly accessKey: string
    readonly allowedCidrs: readonly string[] | null
    /** 静态站点服务间下架回调令牌，取自 SITE_INTERNAL_TOKEN */
    readonly siteInternalToken: string | null
    /** 云存储桶名，取自 MEDIA_STORAGE_BUCKET，留空默认 cbos */
    readonly storageBucket: string
}

let cachedConfig: ContentFunctionConfig | null = null

export function getConfig(): ContentFunctionConfig {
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
        allowedCidrs: readCidrs('CONTENT_ALLOWED_CIDRS'),
        siteInternalToken: readEnvString('SITE_INTERNAL_TOKEN'),
        storageBucket: readStorageBucket(),
    }
    return cachedConfig
}

export function resetConfigForTest(): void {
    cachedConfig = null
}
