/**
 * 日志查询函数配置：集中读取环境变量并缓存，解析失败立即抛错。
 * 复用约定：字符串读取委托 @packages/fn，会话鉴权密钥与 auth 云函数保持同源同值。
 * 关键约束：不打印、不回显任何密钥；缺失环境 ID、API Key 或 CSRF 密钥时 fail-fast。
 */
import { readEnvString, type CloudBaseAppConfig } from '@packages/fn'

export interface SystemFunctionConfig extends CloudBaseAppConfig {
    readonly csrfSecret: string
    readonly secretId: string | null
    readonly secretKey: string | null
}

let cachedConfig: SystemFunctionConfig | null = null

export function getConfig(): SystemFunctionConfig {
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
        accessKey: apiKey,
        csrfSecret,
        secretId: readEnvString('CLOUDBASE_SECRET_ID'),
        secretKey: readEnvString('CLOUDBASE_SECRET_KEY'),
    }
    return cachedConfig
}

export function resetConfigForTest(): void {
    cachedConfig = null
}
