/**
 * 内容函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：CIDR 与密钥校验委托 @packages/fn，会话 Cookie 与 CSRF 算法与 auth 云函数一致。
 * 关键约束：不打印任何密钥；CIDR 白名单可选，不带默认凭据运行。
 */
import { readCidrs, readEnvString } from '@packages/fn'

export interface ContentFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    /** SDK 凭证字段：与 apiKey 同值，供 createLazyApp / createLogSink 使用 */
    readonly accessKey: string
    readonly csrfSecret: string
    readonly allowedCidrs: readonly string[] | null
    /** 媒体长期访问 CDN 域名，取自 VITE_FILE_DOMAIN */
    readonly mediaCdnDomain: string | null
    /** 浏览器跨域精确来源白名单，取自 AUTH_CORS_ORIGINS */
    readonly corsOrigins: readonly string[]
}

let cachedConfig: ContentFunctionConfig | null = null

export function getConfig(): ContentFunctionConfig {
    if (cachedConfig !== null) return cachedConfig
    const envId = readEnvString('CLOUDBASE_ENV_ID')
    if (envId === null) throw new Error('缺少 CLOUDBASE_ENV_ID')
    const apiKey = readEnvString('CLOUDBASE_APIKEY')
    if (apiKey === null) throw new Error('缺少 CLOUDBASE_APIKEY')
    const csrfSecret = readEnvString('CSRF_TOKEN_SECRET')
    if (csrfSecret === null) throw new Error('缺少 CSRF_TOKEN_SECRET')
    cachedConfig = {
        envId,
        region: readEnvString('CLOUDBASE_REGION'),
        apiKey,
        accessKey: apiKey,
        csrfSecret,
        allowedCidrs: readCidrs('CONTENT_ALLOWED_CIDRS'),
        mediaCdnDomain: readEnvString('VITE_FILE_DOMAIN'),
        corsOrigins: (readEnvString('AUTH_CORS_ORIGINS') ?? '')
            .split(',')
            .map((item) => item.trim())
            .filter((item) => item.length > 0),
    }
    return cachedConfig
}

export function resetConfigForTest(): void {
    cachedConfig = null
}
