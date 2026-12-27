/**
 * 服务函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：CIDR 与密钥校验委托 @packages/fn，Bearer 身份解析委托 @packages/fn。
 * 关键约束：不打印任何密钥；CIDR 白名单、媒体 CDN 域名、内部调用密钥与小程序凭据可选，不带默认凭据运行。
 */
import { readCidrs, readEnvString } from '@packages/fn'

export interface ServiceFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    /** SDK 凭证字段：与 apiKey 同值，供 createLogSink 与 RDB 使用 */
    readonly accessKey: string
    readonly allowedCidrs: readonly string[] | null
    /** 媒体长期访问 CDN 域名，取自 VITE_FILE_DOMAIN */
    readonly mediaCdnDomain: string | null
    /** 内部调用 Bearer 密钥；未配置时内部端点返回 503 */
    readonly internalKey: string | null
    /** 微信小程序凭据：订阅消息发送用，任一缺失视为通道未配置 */
    readonly wechatMiniAppId: string | null
    readonly wechatMiniAppSecret: string | null
    /** 灰度网关白名单域名与灰度小程序版本，未配置时不切流 */
    readonly grayGatewayHosts: readonly string[]
    readonly grayVersions: readonly string[]
    /** 离线凭证本地加密密钥，未配置时端侧不得保存凭证 */
    readonly offlineCredentialKey: string | null
    /** 外向屏常驻服务地址与内部推送密钥，未配置时仅落库不广播 */
    readonly displayWsHost: string | null
    readonly displayInternalKey: string | null
}

function readEnvList(name: string): readonly string[] {
    const raw = readEnvString(name)
    if (raw === null) return []
    return raw.split(',').map((item) => item.trim()).filter((item) => item.length > 0)
}

let cachedConfig: ServiceFunctionConfig | null = null

export function getConfig(): ServiceFunctionConfig {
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
        allowedCidrs: readCidrs('SERVICE_ALLOWED_CIDRS'),
        mediaCdnDomain: readEnvString('VITE_FILE_DOMAIN'),
        internalKey: readEnvString('SERVICE_INTERNAL_KEY'),
        wechatMiniAppId: readEnvString('WECHAT_MINI_APP_ID'),
        wechatMiniAppSecret: readEnvString('WECHAT_MINI_APP_SECRET'),
        grayGatewayHosts: readEnvList('GRAY_GATEWAY_HOSTS').filter((host) => /^[A-Za-z0-9.-]+$/u.test(host)),
        grayVersions: readEnvList('GRAY_VERSIONS'),
        offlineCredentialKey: readEnvString('OFFLINE_CREDENTIAL_KEY'),
        displayWsHost: readEnvString('DISPLAY_WS_HOST'),
        displayInternalKey: readEnvString('DISPLAY_INTERNAL_KEY'),
    }
    return cachedConfig
}

export function resetConfigForTest(): void {
    cachedConfig = null
}
