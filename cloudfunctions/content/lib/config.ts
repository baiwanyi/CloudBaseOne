/**
 * 内容函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：会话 Cookie 与 CSRF 算法与 auth 云函数一致，权限码经 auth_dir_* RPC 读取。
 * 关键约束：不打印任何密钥；CIDR 白名单可选，不带默认凭据运行。
 */
import { timingSafeEqual } from 'node:crypto'

export interface ContentFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    readonly csrfSecret: string
    readonly allowedCidrs: readonly string[] | null
}

function readString(name: string): string | null {
    const value = process.env[name]
    if (value === undefined || value.trim().length === 0) return null
    return value.trim()
}

function isValidCidr(value: string): boolean {
    const [address, prefix] = value.split('/')
    if (address === undefined) return false
    const octets = address.split('.')
    const isIpv4 = octets.length === 4 && octets.every((octet) => /^\d{1,3}$/u.test(octet) && Number(octet) <= 255)
    if (isIpv4) return prefix === undefined || (/^\d{1,2}$/u.test(prefix) && Number(prefix) <= 32)
    return /^[0-9a-fA-F:]{2,45}$/u.test(address) && address.includes(':')
}

function readCidrs(): readonly string[] | null {
    const raw = readString('CONTENT_ALLOWED_CIDRS')
    if (raw === null) return null
    const values = raw.split(',').map((item) => item.trim()).filter((item) => item.length > 0)
    if (values.length === 0) return null
    for (const value of values) {
        if (!isValidCidr(value)) throw new Error('CONTENT_ALLOWED_CIDRS 含非法来源规则')
    }
    return values
}

let cachedConfig: ContentFunctionConfig | null = null

export function getConfig(): ContentFunctionConfig {
    if (cachedConfig !== null) return cachedConfig
    const envId = readString('CLOUDBASE_ENV_ID')
    if (envId === null) throw new Error('缺少 CLOUDBASE_ENV_ID')
    const apiKey = readString('CLOUDBASE_APIKEY')
    if (apiKey === null) throw new Error('缺少 CLOUDBASE_APIKEY')
    const csrfSecret = readString('CSRF_TOKEN_SECRET')
    if (csrfSecret === null) throw new Error('缺少 CSRF_TOKEN_SECRET')
    cachedConfig = { envId, region: readString('CLOUDBASE_REGION'), apiKey, csrfSecret, allowedCidrs: readCidrs() }
    return cachedConfig
}

export function resetConfigForTest(): void {
    cachedConfig = null
}

export function isCidrAllowed(ip: string | null, rules: readonly string[] | null): boolean {
    if (rules === null || rules.length === 0) return true
    if (ip === null) return false
    return rules.some((rule) => {
        if (!rule.includes('/')) return ip === rule
        const [network, bitsRaw] = rule.split('/')
        if (network === undefined || bitsRaw === undefined) return false
        const bits = Number(bitsRaw)
        const toInt = (value: string): number => value.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0
        const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
        return (toInt(ip) & mask) === (toInt(network) & mask)
    })
}

export function isSecretValid(provided: string, actual: string): boolean {
    const left = Buffer.from(provided, 'utf8')
    const right = Buffer.from(actual, 'utf8')
    return left.length === right.length && timingSafeEqual(left, right)
}
