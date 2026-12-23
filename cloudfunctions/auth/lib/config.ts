/**
 * 认证函数配置：集中读取并校验环境变量，解析失败立即抛错。
 * 复用约定：会话密钥、CSRF 密钥与环境 API Key 均来自环境变量，不设默认凭据、不回显密钥。
 * 关键约束：缺失环境 ID、API Key、会话密钥或 CSRF 密钥时 fail-fast；刷新端点仅在 REFRESH_ENABLED=true 时开放；跨域白名单为空时关闭 CORS。
 */
import { readEnvInt, readEnvString } from '@cloudbaseone/fn'
import { parseMasterKey } from 'cloudfunctionone/device-auth/crypto'

/** 认证函数运行时配置 */
export interface AuthFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    readonly sessionKey: Buffer
    readonly csrfSecret: string
    readonly sessionTtlSeconds: number
    readonly absoluteSessionTtlSeconds: number
    readonly renewThresholdSeconds: number
    readonly blockWindowSeconds: number
    readonly maxIpFailures: number
    readonly maxUserFailures: number
    readonly blockDurationSeconds: number
    readonly rateLimitWindowSeconds: number
    readonly loginRateLimit: number
    readonly globalRateLimit: number
    readonly refreshEnabled: boolean
    readonly refreshTtlSeconds: number
    readonly corsOrigins: readonly string[]
}

/** SESSION_TTL 的 30 天默认值、绝对寿命与续期阈值 15 天 */
const DEFAULT_SESSION_TTL = 30 * 24 * 3600
const DEFAULT_ABSOLUTE_SESSION_TTL = 30 * 24 * 3600
const DEFAULT_RENEW_THRESHOLD = 15 * 24 * 3600
const DEFAULT_BLOCK_WINDOW = 5 * 60
const DEFAULT_BLOCK_DURATION = 30 * 60
/** 限流窗口 60 秒，登录 30 次/分钟，全局 100 次/分钟；刷新令牌 7 天 */
const DEFAULT_RATE_LIMIT_WINDOW = 60
const DEFAULT_LOGIN_RATE_LIMIT = 30
const DEFAULT_GLOBAL_RATE_LIMIT = 100
const DEFAULT_REFRESH_TTL = 7 * 24 * 3600

/** 读取逗号分隔的精确来源白名单；空串返回空数组 */
function readCorsOrigins(): readonly string[] {
    const raw = readEnvString('AUTH_CORS_ORIGINS')
    if (raw === null) return []
    return raw.split(',').map((item) => item.trim()).filter((item) => item.length > 0)
}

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
        absoluteSessionTtlSeconds: readEnvInt('ABSOLUTE_SESSION_TTL_SECONDS', DEFAULT_ABSOLUTE_SESSION_TTL),
        renewThresholdSeconds: readEnvInt('RENEW_THRESHOLD_SECONDS', DEFAULT_RENEW_THRESHOLD),
        blockWindowSeconds: readEnvInt('BLOCK_WINDOW_SECONDS', DEFAULT_BLOCK_WINDOW),
        maxIpFailures: readEnvInt('MAX_IP_FAILURES', 10),
        maxUserFailures: readEnvInt('MAX_USER_FAILURES', 5),
        blockDurationSeconds: readEnvInt('BLOCK_DURATION_SECONDS', DEFAULT_BLOCK_DURATION),
        rateLimitWindowSeconds: readEnvInt('RATE_LIMIT_WINDOW_SECONDS', DEFAULT_RATE_LIMIT_WINDOW),
        loginRateLimit: readEnvInt('LOGIN_RATE_LIMIT', DEFAULT_LOGIN_RATE_LIMIT),
        globalRateLimit: readEnvInt('GLOBAL_RATE_LIMIT', DEFAULT_GLOBAL_RATE_LIMIT),
        refreshEnabled: readEnvString('REFRESH_ENABLED') === 'true',
        refreshTtlSeconds: readEnvInt('REFRESH_TTL_SECONDS', DEFAULT_REFRESH_TTL),
        corsOrigins: readCorsOrigins(),
    }
}
