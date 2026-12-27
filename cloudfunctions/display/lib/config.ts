/**
 * 外向屏轮播函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：CIDR 与字符串读取委托 @packages/fn，租户会话解析复用相同凭证。
 * 关键约束：不打印任何密钥；CIDR 白名单可选，为空时仅允许默认来源。
 */
import { readCidrs, readEnvString } from '@packages/fn'

export interface DisplayFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    readonly accessKey: string
    readonly allowedCidrs: readonly string[] | null
}

let cachedConfig: DisplayFunctionConfig | null = null

export function getConfig(): DisplayFunctionConfig {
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
        allowedCidrs: readCidrs('DISPLAY_ALLOWED_CIDRS'),
    }
    return cachedConfig
}
