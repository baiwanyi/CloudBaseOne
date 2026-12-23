/**
 * 系统配置函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：CIDR 与字符串读取委托 @cloudbaseone/fn，加解密主密钥复用 device-auth 的 parseMasterKey。
 * 关键约束：不打印、不回显任何密钥；管理密钥长度不低于 32 位，不带默认凭据运行。
 */
import { timingSafeEqual } from 'node:crypto'
import { readCidrs, readEnvString } from '@cloudbaseone/fn'
import { parseMasterKey } from 'cloudfunctionone/device-auth/crypto'

export interface OptionsFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string | null
    /** SDK 凭证字段：与 apiKey 同值，供 createLazyApp / createLogSink 使用 */
    readonly accessKey: string | null
    /** 会话鉴权用 CSRF 密钥，需与 auth 云函数同源同值 */
    readonly csrfSecret: string | null
    readonly encryptionKeys: readonly Buffer[]
    readonly adminKeys: readonly string[]
    readonly allowedCidrs: readonly string[] | null
}

function readEncryptionKeys(): readonly Buffer[] {
    const primary = readEnvString('OPTIONS_ENCRYPTION_KEY')
    if (primary === null) throw new Error('缺少 OPTIONS_ENCRYPTION_KEY')
    const keys = [parseMasterKey(primary)]
    const next = readEnvString('OPTIONS_ENCRYPTION_KEY_NEXT')
    if (next !== null) keys.push(parseMasterKey(next))
    return keys
}

function readAdminKeys(): readonly string[] {
    const keys = [readEnvString('OPTIONS_ADMIN_KEY'), readEnvString('OPTIONS_ADMIN_KEY_NEXT')]
        .filter((value): value is string => value !== null)
    if (keys.length === 0) throw new Error('缺少 OPTIONS_ADMIN_KEY')
    for (const key of keys) {
        if (key.length < 32) throw new Error('管理密钥长度不得低于 32 位')
    }
    return keys
}

let cachedConfig: OptionsFunctionConfig | null = null

export function getConfig(): OptionsFunctionConfig {
    if (cachedConfig !== null) return cachedConfig
    const envId = readEnvString('CLOUDBASE_ENV_ID')
    if (envId === null) throw new Error('缺少 CLOUDBASE_ENV_ID')
    const apiKey = readEnvString('CLOUDBASE_APIKEY')
    cachedConfig = {
        envId,
        region: readEnvString('CLOUDBASE_REGION'),
        apiKey,
        accessKey: apiKey,
        csrfSecret: readEnvString('CSRF_TOKEN_SECRET'),
        encryptionKeys: readEncryptionKeys(),
        adminKeys: readAdminKeys(),
        allowedCidrs: readCidrs('OPTIONS_ALLOWED_CIDRS'),
    }
    return cachedConfig
}

export function resetConfigForTest(): void {
    cachedConfig = null
}

/** 常量时间校验管理密钥：任一槽匹配即通过 */
export function isAdminKeyValid(provided: string): boolean {
    const actual = Buffer.from(provided, 'utf8')
    return getConfig().adminKeys.some((key) => {
        const expected = Buffer.from(key, 'utf8')
        return actual.length === expected.length && timingSafeEqual(actual, expected)
    })
}
