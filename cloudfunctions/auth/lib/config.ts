/**
 * 认证函数配置：集中读取并校验环境变量，解析失败立即抛错。
 * 复用约定：环境标识、区域与服务端 API Key 供 @packages/fn 的租户身份解析、租户 RPC 与日志写出使用，不设默认凭据、不回显密钥。
 * 关键约束：缺失环境 ID 或服务端 API Key 时 fail-fast。
 */
import { readEnvString } from '@packages/fn'

/** 认证函数运行时配置 */
export interface AuthFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    /** SDK 凭证字段：与 apiKey 同值，供租户身份解析、租户 RPC 与日志写出使用 */
    readonly accessKey: string
    readonly wechatMiniAppId: string | null
    readonly wechatMiniAppSecret: string | null
    readonly terminalSessionKey: string | null
}

/** 读取配置；环境 ID 与服务端 API Key 缺失时抛错 */
export function readConfig(): AuthFunctionConfig {
    const envId = readEnvString('CLOUDBASE_ENV_ID')
    if (envId === null) throw new Error('缺少 CLOUDBASE_ENV_ID')
    const apiKey = readEnvString('CLOUDBASE_APIKEY')
    if (apiKey === null) throw new Error('缺少 CLOUDBASE_APIKEY')
    return {
        envId,
        region: readEnvString('CLOUDBASE_REGION'),
        apiKey,
        accessKey: apiKey,
        wechatMiniAppId: readEnvString('WECHAT_MINI_APP_ID'),
        wechatMiniAppSecret: readEnvString('WECHAT_MINI_APP_SECRET'),
        terminalSessionKey: readEnvString('TERMINAL_SESSION_KEY'),
    }
}
