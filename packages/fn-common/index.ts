/**
 * 云函数通用基础设施：入口路径适配、环境变量收窄与来源/密钥校验的纯函数集合。
 * 复用约定：各云函数只注入自身的前缀与路由根，不再各自复制 readHttpPath 与配置解析样板。
 * 关键约束：本模块不读取任何具体环境变量名，不缓存配置，不打印密钥；判定逻辑保持常量时间比较。
 */
import { CloudBaseApp, DatabaseService } from 'cloudsdkone'
import type { CloudBaseAppConfig } from './types'

export type { CloudBaseAppConfig } from './types'

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 读取环境变量并收窄为非空字符串，缺失返回 null */
export function readEnvString(name: string, env: NodeJS.ProcessEnv = process.env): string | null {
    const value = env[name]
    if (value === undefined || value.trim().length === 0) return null
    return value.trim()
}

/** 读取正整数环境变量，非法值抛错，缺失时返回默认值 */
export function readEnvInt(name: string, fallback: number, env: NodeJS.ProcessEnv = process.env): number {
    const raw = readEnvString(name, env)
    if (raw === null) return fallback
    const parsed = Number(raw)
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        throw new Error(`${name} 必须为正整数`)
    }
    return parsed
}

/** 校验单个 CIDR 规则（IPv4 或 IPv6）是否合法 */
export function isValidCidr(value: string): boolean {
    const [address, prefix] = value.split('/')
    if (address === undefined) return false
    const octets = address.split('.')
    const isIpv4 = octets.length === 4 && octets.every((octet) => /^\d{1,3}$/u.test(octet) && Number(octet) <= 255)
    if (isIpv4) {
        return prefix === undefined || (/^\d{1,2}$/u.test(prefix) && Number(prefix) <= 32)
    }
    return /^[0-9a-fA-F:]{2,45}$/u.test(address) && address.includes(':')
}

/** 解析逗号分隔的 CIDR 白名单；无有效规则返回 null */
export function readCidrs(
    name: string,
    env: NodeJS.ProcessEnv = process.env,
    validate: (value: string) => boolean = isValidCidr,
): readonly string[] | null {
    const raw = readEnvString(name, env)
    if (raw === null) return null
    const values = raw.split(',').map((item) => item.trim()).filter((item) => item.length > 0)
    if (values.length === 0) return null
    if (values.some((value) => !validate(value))) {
        throw new Error(`${name} 含非法来源规则`)
    }
    return values
}

/** 判断来源 IP 是否命中白名单；无规则时放行，缺失 IP 且存在规则时拒绝 */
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

/** 常量时间比较两个字符串密钥，长度不等直接返回 false */
export function isSecretValid(provided: string, actual: string, equals: (a: Buffer, b: Buffer) => boolean): boolean {
    const left = Buffer.from(provided, 'utf8')
    const right = Buffer.from(actual, 'utf8')
    return left.length === right.length && equals(left, right)
}

/** 从事件读取并规范化 HTTP 路径：剥查询串、补回被网关剥掉的前缀 */
export function readHttpPath(event: unknown, apiPrefix: string, routeRoots: readonly string[]): string {
    if (!isRecord(event)) return '/'
    const path = event['path']
    if (typeof path !== 'string') return '/'
    const normalized = path.split('?')[0] ?? '/'
    if (normalized === apiPrefix) return `${apiPrefix}/`
    if (routeRoots.some((root) => normalized === root || normalized.startsWith(`${root}/`))) {
        return `${apiPrefix}${normalized}`
    }
    return normalized
}

/** 用规范化路径替换事件中的 path */
export function withPath(event: unknown, path: string): unknown {
    return isRecord(event) ? { ...event, path } : event
}

/** 延迟初始化的 SDK 句柄：首次使用时按配置创建实例并缓存 */
export interface LazyApp {
    readonly getApp: () => ReturnType<typeof CloudBaseApp.getInstance>
    readonly getDatabase: () => DatabaseService
}

/** 创建延迟 SDK 句柄：配置由调用方注入，实例在函数内复用不再重复创建 */
export function createLazyApp(config: () => CloudBaseAppConfig): LazyApp {
    let app: ReturnType<typeof CloudBaseApp.getInstance> | null = null
    let database: DatabaseService | null = null
    const getApp = (): ReturnType<typeof CloudBaseApp.getInstance> => {
        if (app === null) {
            const value = config()
            app = CloudBaseApp.getInstance({
                env: value.envId,
                ...(value.region === null ? {} : { region: value.region }),
                ...(value.accessKey === null ? {} : { accessKey: value.accessKey }),
            })
        }
        return app
    }
    const getDatabase = (): DatabaseService => {
        if (database === null) database = new DatabaseService(getApp())
        return database
    }
    return { getApp, getDatabase }
}
