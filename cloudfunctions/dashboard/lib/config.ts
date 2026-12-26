/**
 * 经营看板函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：CIDR 与字符串读取委托 @packages/fn，Bearer 身份解析委托 @packages/fn。
 * 关键约束：不打印任何密钥；内部端点未配置密钥时返回 503。
 */
import { readCidrs, readEnvString } from '@packages/fn'

export interface DashboardFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    readonly accessKey: string
    readonly allowedCidrs: readonly string[] | null
    readonly internalKey: string | null
}

let cachedConfig: DashboardFunctionConfig | null = null

export function getConfig(): DashboardFunctionConfig {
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
        allowedCidrs: readCidrs('DASHBOARD_ALLOWED_CIDRS'),
        internalKey: readEnvString('DASHBOARD_INTERNAL_KEY'),
    }
    return cachedConfig
}

export function resetConfigForTest(): void {
    cachedConfig = null
}
