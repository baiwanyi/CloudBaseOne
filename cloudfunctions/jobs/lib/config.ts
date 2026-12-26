/**
 * 定时任务函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：字符串与 CIDR 读取委托 @packages/fn，租户取固定默认租户。
 * 关键约束：不打印任何密钥；未配置调度密钥时内部端点返回 503。
 */
import { DEFAULT_TENANT_ID } from '@packages/contracts'
import { readCidrs, readEnvString } from '@packages/fn'

export interface JobsConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    readonly accessKey: string
    readonly tenantId: number
    readonly internalKey: string | null
    readonly allowedCidrs: readonly string[] | null
}

let cachedConfig: JobsConfig | null = null

export function getConfig(): JobsConfig {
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
        tenantId: DEFAULT_TENANT_ID,
        internalKey: readEnvString('JOBS_INTERNAL_KEY'),
        allowedCidrs: readCidrs('JOBS_ALLOWED_CIDRS'),
    }
    return cachedConfig
}
