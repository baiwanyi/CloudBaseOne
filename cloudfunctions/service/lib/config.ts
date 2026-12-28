/**
 * 服务函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：CIDR 与环境变量读取委托 @packages/fn，配置在进程内单例缓存。
 * 关键约束：不打印任何密钥；仅声明文件域所需变量，不设默认凭据。
 */
import { readCidrs, readEnvString, readStorageBucket } from '@packages/fn'

/** 服务函数运行时配置 */
export interface ServiceFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    /** SDK 凭证字段：与 apiKey 同值，供 createLogSink 与 RDB 使用 */
    readonly accessKey: string
    readonly allowedCidrs: readonly string[] | null
    /** 媒体长期访问 CDN 域名，取自 VITE_FILE_DOMAIN */
    readonly mediaCdnDomain: string | null
    /** 云存储桶名，取自 MEDIA_STORAGE_BUCKET，留空默认 cbos */
    readonly storageBucket: string
}

let cachedConfig: ServiceFunctionConfig | null = null

/** 读取并缓存运行时配置；环境 ID 或 API Key 缺失时 fail-fast */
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
        storageBucket: readStorageBucket(),
    }
    return cachedConfig
}

/** 测试用：清空配置缓存 */
export function resetConfigForTest(): void {
    cachedConfig = null
}
