/**
 * 系统配置函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：加解密主密钥复用 device-auth 的 parseMasterKey，支持当前/下一双槽轮换；
 * 管理密钥采用常量时间比较，CIDR 白名单可选。
 * 关键约束：不打印、不回显任何密钥；管理密钥长度不低于 32 位，不带默认凭据运行。
 */
import { timingSafeEqual } from 'node:crypto'
import { parseMasterKey } from 'cloudfunctionone/device-auth/crypto'

export interface OptionsFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string | null
    /** 会话鉴权用 CSRF 密钥，需与 auth 云函数同源同值 */
    readonly csrfSecret: string | null
    readonly encryptionKeys: readonly Buffer[]
    readonly adminKeys: readonly string[]
    readonly allowedCidrs: readonly string[] | null
}

function readString(name: string): string | null {
    const value = process.env[name]
    if (value === undefined || value.trim().length === 0) return null
    return value.trim()
}

function readEncryptionKeys(): readonly Buffer[] {
    const primary = readString('OPTIONS_ENCRYPTION_KEY')
    if (primary === null) throw new Error('缺少 OPTIONS_ENCRYPTION_KEY')
    const keys = [parseMasterKey(primary)]
    const next = readString('OPTIONS_ENCRYPTION_KEY_NEXT')
    if (next !== null) keys.push(parseMasterKey(next))
    return keys
}

function readAdminKeys(): readonly string[] {
    const keys = [readString('OPTIONS_ADMIN_KEY'), readString('OPTIONS_ADMIN_KEY_NEXT')]
        .filter((value): value is string => value !== null)
    if (keys.length === 0) throw new Error('缺少 OPTIONS_ADMIN_KEY')
    for (const key of keys) {
        if (key.length < 32) throw new Error('管理密钥长度不得低于 32 位')
    }
    return keys
}

function isValidCidr(value: string): boolean {
    const [address, prefix] = value.split('/')
    if (address === undefined) return false
    const octets = address.split('.')
    const isIpv4 = octets.length === 4 && octets.every((octet) => /^\d{1,3}$/u.test(octet) && Number(octet) <= 255)
    if (isIpv4) {
        return prefix === undefined || (/^\d{1,2}$/u.test(prefix) && Number(prefix) <= 32)
    }
    return /^[0-9a-fA-F:]{2,45}$/u.test(address) && address.includes(':')
}

function readCidrs(): readonly string[] | null {
    const raw = readString('OPTIONS_ALLOWED_CIDRS')
    if (raw === null) return null
    const values = raw.split(',').map((item) => item.trim()).filter((item) => item.length > 0)
    if (values.length === 0) return null
    for (const value of values) {
        if (!isValidCidr(value)) throw new Error('OPTIONS_ALLOWED_CIDRS 含非法来源规则')
    }
    return values
}

let cachedConfig: OptionsFunctionConfig | null = null

export function getConfig(): OptionsFunctionConfig {
    if (cachedConfig !== null) return cachedConfig
    const envId = readString('CLOUDBASE_ENV_ID')
    if (envId === null) throw new Error('缺少 CLOUDBASE_ENV_ID')
    cachedConfig = {
        envId,
        region: readString('CLOUDBASE_REGION'),
        apiKey: readString('CLOUDBASE_APIKEY'),
        csrfSecret: readString('CSRF_TOKEN_SECRET'),
        encryptionKeys: readEncryptionKeys(),
        adminKeys: readAdminKeys(),
        allowedCidrs: readCidrs(),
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
