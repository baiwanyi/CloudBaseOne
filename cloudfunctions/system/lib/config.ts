/**
 * 日志查询函数配置：集中读取环境变量并缓存，解析失败立即抛错。
 * 复用约定：字符串读取委托 @packages/fn，Bearer 身份解析与日志能力复用 @packages/fn。
 * 关键约束：不打印、不回显任何密钥；缺失环境 ID 或 API Key 时 fail-fast。
 */
import { readEnvString, type CloudBaseAppConfig } from '@packages/fn'

export interface SystemFunctionConfig extends CloudBaseAppConfig {
    readonly secretId: string | null
    readonly secretKey: string | null
    /** 快照文件加密密钥；未配置或过短时拒绝创建与恢复快照 */
    readonly snapshotKey: string | null
    /** 快照恢复二次确认令牌；未配置或过短时拒绝恢复 */
    readonly restoreToken: string | null
    /** 内部运维任务（每日快照）Bearer 密钥；未配置时内部端点返回 503 */
    readonly opsKey: string | null
    /** 积分服务网关地址与内部调用密钥；缺一则导出跳过积分计费 */
    readonly creditServiceUrl: string | null
    readonly creditInternalKey: string | null
}

let cachedConfig: SystemFunctionConfig | null = null

export function getConfig(): SystemFunctionConfig {
    if (cachedConfig !== null) return cachedConfig
    const envId = readEnvString('CLOUDBASE_ENV_ID')
    if (envId === null) throw new Error('缺少 CLOUDBASE_ENV_ID')
    const apiKey = readEnvString('CLOUDBASE_APIKEY')
    if (apiKey === null) throw new Error('缺少 CLOUDBASE_APIKEY')
    cachedConfig = {
        envId,
        region: readEnvString('CLOUDBASE_REGION'),
        accessKey: apiKey,
        secretId: readEnvString('CLOUDBASE_SECRET_ID'),
        secretKey: readEnvString('CLOUDBASE_SECRET_KEY'),
        snapshotKey: readEnvString('OPS_SNAPSHOT_KEY'),
        restoreToken: readEnvString('OPS_RESTORE_TOKEN'),
        opsKey: readEnvString('SYSTEM_OPS_KEY'),
        creditServiceUrl: readEnvString('CREDIT_SERVICE_URL'),
        creditInternalKey: readEnvString('CREDIT_INTERNAL_KEY'),
    }
    return cachedConfig
}

export function resetConfigForTest(): void {
    cachedConfig = null
}
