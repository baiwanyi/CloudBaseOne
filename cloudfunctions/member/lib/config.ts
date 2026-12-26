/**
 * 会员函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：CIDR 与字符串读取委托 @packages/fn，内部管理密钥按 options 同一常量时间比较约定。
 * 关键约束：不打印任何密钥；MEMBER_ADMIN_KEY 长度不低于 32 位并支持 _NEXT 轮换槽，不带默认凭据运行。
 */
import { timingSafeEqual } from 'node:crypto'
import { readCidrs, readEnvString } from '@packages/fn'

export interface MemberFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    /** SDK 凭证字段：与 apiKey 同值，供 createLogSink 与 RDB 使用 */
    readonly accessKey: string
    readonly adminKeys: readonly string[]
    readonly allowedCidrs: readonly string[] | null
}

function readAdminKeys(): readonly string[] {
    const keys = [readEnvString('MEMBER_ADMIN_KEY'), readEnvString('MEMBER_ADMIN_KEY_NEXT')].filter(
        (value): value is string => value !== null,
    )
    if (keys.length === 0) throw new Error('缺少 MEMBER_ADMIN_KEY')
    for (const key of keys) {
        if (key.length < 32) throw new Error('会员管理密钥长度不得低于 32 位')
    }
    return keys
}

let cachedConfig: MemberFunctionConfig | null = null

export function getConfig(): MemberFunctionConfig {
    if (cachedConfig !== null) return cachedConfig
    const envId = readEnvString('CLOUDBASE_ENV_ID')
    if (envId === null) throw new Error('缺少 CLOUDBASE_ENV_ID')
    const apiKey = readEnvString('CLOUDBASE_APIKEY')
    if (apiKey === null) throw new Error('缺少 CLOUDBASE_APIKEY')
    cachedConfig = {
        envId,
        region: readEnvString('CLOUDBASE_REGION'),
        apiKey,
        accessKey: apiKey,
        adminKeys: readAdminKeys(),
        allowedCidrs: readCidrs('MEMBER_ALLOWED_CIDRS'),
    }
    return cachedConfig
}

export function resetConfigForTest(): void {
    cachedConfig = null
}

/** 常量时间校验内部管理密钥：任一槽匹配即通过 */
export function isAdminKeyValid(provided: string): boolean {
    const actual = Buffer.from(provided, 'utf8')
    return getConfig().adminKeys.some((key) => {
        const expected = Buffer.from(key, 'utf8')
        return actual.length === expected.length && timingSafeEqual(actual, expected)
    })
}
