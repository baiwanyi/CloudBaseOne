/**
 * 认证函数配置：集中读取并校验环境变量，解析失败立即抛错。
 * 复用约定：会话密钥、CSRF 密钥与环境 API Key 均来自环境变量，不设默认凭据、不回显密钥。
 * 关键约束：缺失环境 ID、API Key、会话密钥或 CSRF 密钥时 fail-fast；TTL 与封禁阈值可配置且有安全默认值。
 */
import { readEnvInt, readEnvString } from '@cloudbaseone/fn-common'
import { parseMasterKey } from 'cloudfunctionone/device-auth/crypto'

/** 认证函数运行时配置 */
export interface AuthFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    readonly sessionKey: Buffer
    readonly csrfSecret: string
    readonly sessionTtlSeconds: number
    readonly renewThresholdSeconds: number
    readonly blockWindowSeconds: number
    readonly maxIpFailures: number
    readonly maxUserFailures: number
    readonly blockDurationSeconds: number
}

/** SESSION_TTL 的 30 天默认值与续期阈值 15 天 */
const DEFAULT_SESSION_TTL = 30 * 24 * 3600
const DEFAULT_RENEW_THRESHOLD = 15 * 24 * 3600
const DEFAULT_BLOCK_WINDOW = 5 * 60
const DEFAULT_BLOCK_DURATION = 30 * 60

/** 读取配置；环境 ID、API Key、会话密钥与 CSRF 密钥缺失时抛错 */
export function readConfig(): AuthFunctionConfig {
    const envId = readEnvString('CLOUDBASE_ENV_ID')
    if (envId === null) throw new Error('缺少 CLOUDBASE_ENV_ID')
    const apiKey = readEnvString('CLOUDBASE_APIKEY')
    if (apiKey === null) throw new Error('缺少 CLOUDBASE_APIKEY')
    const sessionKeyRaw = readEnvString('AUTH_SESSION_KEY')
    if (sessionKeyRaw === null) throw new Error('缺少 AUTH_SESSION_KEY')
    const csrfSecret = readEnvString('CSRF_TOKEN_SECRET')
    if (csrfSecret === null) throw new Error('缺少 CSRF_TOKEN_SECRET')
    return {
        envId,
        region: readEnvString('CLOUDBASE_REGION'),
        apiKey,
        sessionKey: parseMasterKey(sessionKeyRaw),
        csrfSecret,
        sessionTtlSeconds: readEnvInt('SESSION_TTL_SECONDS', DEFAULT_SESSION_TTL),
        renewThresholdSeconds: readEnvInt('RENEW_THRESHOLD_SECONDS', DEFAULT_RENEW_THRESHOLD),
        blockWindowSeconds: readEnvInt('BLOCK_WINDOW_SECONDS', DEFAULT_BLOCK_WINDOW),
        maxIpFailures: readEnvInt('MAX_IP_FAILURES', 10),
        maxUserFailures: readEnvInt('MAX_USER_FAILURES', 5),
        blockDurationSeconds: readEnvInt('BLOCK_DURATION_SECONDS', DEFAULT_BLOCK_DURATION),
    }
}
