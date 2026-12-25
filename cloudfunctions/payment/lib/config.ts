/**
 * 支付体系函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：支付凭证按函数分域注入，仅云端环境变量可见；前端不持有任何密钥与默认回退值。
 * 关键约束：管理端点在凭证缺失时仍可读取记录；下单/回调等资金路径缺凭证时明确失败。
 */
import { readCidrs, readEnvString } from '@packages/fn'

export interface PaymentFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    readonly accessKey: string
    readonly csrfSecret: string
    readonly allowedCidrs: readonly string[] | null
    readonly appId: string | null
    readonly mchId: string | null
    readonly apiV3Key: string | null
    readonly privateKey: string | null
    readonly serialNo: string | null
    readonly publicKeyId: string | null
    readonly publicKey: string | null
    readonly notifyUrl: string | null
}

/** 微信支付网关凭证：资金路径使用前必须已就绪 */
export interface WechatPayCredentials {
    readonly appId: string
    readonly mchId: string
    readonly apiV3Key: string
    readonly privateKey: string
    readonly serialNo: string
    readonly publicKeyId: string
    readonly publicKey: string
    readonly notifyUrl: string
}

let cachedConfig: PaymentFunctionConfig | null = null

export function getConfig(): PaymentFunctionConfig {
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
        apiKey,
        accessKey: apiKey,
        csrfSecret,
        allowedCidrs: readCidrs('PAYMENT_ALLOWED_CIDRS'),
        appId: readEnvString('WECHAT_PAY_APP_ID'),
        mchId: readEnvString('WECHAT_PAY_MCH_ID'),
        apiV3Key: readEnvString('WECHAT_PAY_API_V3_KEY'),
        privateKey: readEnvString('WECHAT_PAY_PRIVATE_KEY'),
        serialNo: readEnvString('WECHAT_PAY_SERIAL_NO'),
        publicKeyId: readEnvString('WECHAT_PAY_PUBLIC_KEY_ID'),
        publicKey: readEnvString('WECHAT_PAY_PUBLIC_KEY'),
        notifyUrl: readEnvString('PAY_NOTIFY_URL'),
    }
    return cachedConfig
}

/** 获取微信支付凭证；缺失任一项即 fail-fast，不使用默认回退值 */
/** 收窄可选凭证：缺失即 fail-fast，不使用默认回退值 */
function requireValue(value: string | null, name: string): string {
    if (value === null) throw new Error(`微信支付配置未就绪，缺少: ${name}`)
    return value
}

export function requireWechatPayCredentials(): WechatPayCredentials {
    const { appId, mchId, apiV3Key, privateKey, serialNo, publicKeyId, publicKey, notifyUrl } = getConfig()
    const required: ReadonlyArray<readonly [string, string | null]> = [
        ['WECHAT_PAY_APP_ID', appId],
        ['WECHAT_PAY_MCH_ID', mchId],
        ['WECHAT_PAY_API_V3_KEY', apiV3Key],
        ['WECHAT_PAY_PRIVATE_KEY', privateKey],
        ['WECHAT_PAY_SERIAL_NO', serialNo],
        ['WECHAT_PAY_PUBLIC_KEY_ID', publicKeyId],
        ['WECHAT_PAY_PUBLIC_KEY', publicKey],
        ['PAY_NOTIFY_URL', notifyUrl],
    ]
    const missing = required.filter(([, value]) => value === null).map(([name]) => name)
    if (missing.length > 0) throw new Error(`微信支付配置未就绪，缺少: ${missing.join(', ')}`)
    return {
        appId: requireValue(appId, 'WECHAT_PAY_APP_ID'),
        mchId: requireValue(mchId, 'WECHAT_PAY_MCH_ID'),
        apiV3Key: requireValue(apiV3Key, 'WECHAT_PAY_API_V3_KEY'),
        privateKey: requireValue(privateKey, 'WECHAT_PAY_PRIVATE_KEY'),
        serialNo: requireValue(serialNo, 'WECHAT_PAY_SERIAL_NO'),
        publicKeyId: requireValue(publicKeyId, 'WECHAT_PAY_PUBLIC_KEY_ID'),
        publicKey: requireValue(publicKey, 'WECHAT_PAY_PUBLIC_KEY'),
        notifyUrl: requireValue(notifyUrl, 'PAY_NOTIFY_URL'),
    }
}

export function resetConfigForTest(): void {
    cachedConfig = null
}

/** 获取微信支付凭证快照；缺失时返回 null，供回调守卫在启动时判定 */
export function getWechatPayCredentialsOrNull(): WechatPayCredentials | null {
    const config = getConfig()
    const { appId, mchId, apiV3Key, privateKey, serialNo, publicKeyId, publicKey, notifyUrl } = config
    if (
        appId === null ||
        mchId === null ||
        apiV3Key === null ||
        privateKey === null ||
        serialNo === null ||
        publicKeyId === null ||
        publicKey === null ||
        notifyUrl === null
    )
        return null
    return {
        appId,
        mchId,
        apiV3Key,
        privateKey,
        serialNo,
        publicKeyId,
        publicKey,
        notifyUrl,
    }
}
