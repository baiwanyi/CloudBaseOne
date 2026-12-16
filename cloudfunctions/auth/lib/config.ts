/**
 * 认证函数配置：集中读取并校验环境变量，解析失败立即抛错。
 * 复用约定：会话密钥与 CSRF 密钥均来自环境变量，不设默认凭据、不回显密钥。
 * 关键约束：生产环境缺失会话密钥或 CSRF 密钥时 fail-fast；TTL 与封禁阈值可配置且有安全默认值。
 */
import { parseMasterKey } from 'cloudbaseone/device-auth/crypto'

/** 认证函数运行时配置 */
export interface AuthFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string | null
    readonly pgDsn: string
    readonly pgSslCa: string | null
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

function readString(name: string): string | null {
    const value = process.env[name]
    if (value === undefined || value.trim().length === 0) return null
    return value.trim()
}

function readInt(name: string, fallback: number): number {
    const raw = readString(name)
    if (raw === null) return fallback
    const parsed = Number(raw)
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        throw new Error(`${name} 必须为正整数`)
    }
    return parsed
}

/** 读取配置；会话密钥与 CSRF 密钥缺失时抛错 */
export function readConfig(): AuthFunctionConfig {
    const envId = readString('CLOUDBASE_ENV_ID')
    if (envId === null) throw new Error('缺少 CLOUDBASE_ENV_ID')
    const pgDsn = readString('PG_DSN')
    if (pgDsn === null) throw new Error('缺少 PG_DSN')
    const sessionKeyRaw = readString('AUTH_SESSION_KEY')
    if (sessionKeyRaw === null) throw new Error('缺少 AUTH_SESSION_KEY')
    const csrfSecret = readString('CSRF_TOKEN_SECRET')
    if (csrfSecret === null) throw new Error('缺少 CSRF_TOKEN_SECRET')
    return {
        envId,
        region: readString('CLOUDBASE_REGION'),
        apiKey: readString('CLOUDBASE_APIKEY'),
        pgDsn,
        pgSslCa: readString('PG_SSL_CA'),
        sessionKey: parseMasterKey(sessionKeyRaw),
        csrfSecret,
        sessionTtlSeconds: readInt('SESSION_TTL_SECONDS', DEFAULT_SESSION_TTL),
        renewThresholdSeconds: readInt('RENEW_THRESHOLD_SECONDS', DEFAULT_RENEW_THRESHOLD),
        blockWindowSeconds: readInt('BLOCK_WINDOW_SECONDS', DEFAULT_BLOCK_WINDOW),
        maxIpFailures: readInt('MAX_IP_FAILURES', 10),
        maxUserFailures: readInt('MAX_USER_FAILURES', 5),
        blockDurationSeconds: readInt('BLOCK_DURATION_SECONDS', DEFAULT_BLOCK_DURATION),
    }
}
