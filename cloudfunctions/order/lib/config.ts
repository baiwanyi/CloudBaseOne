/**
 * 订单履约函数配置：唯一读取 process.env 的位置，解析失败立即抛错。
 * 复用约定：CIDR 与密钥校验委托 @packages/fn，Bearer 身份解析委托 @packages/fn。
 * 关键约束：不打印任何密钥；CIDR 白名单与积分服务调用配置可选，缺失时订单创建跳过积分计费。
 */
import { readCidrs, readEnvString } from '@packages/fn'

export interface OrderFunctionConfig {
    readonly envId: string
    readonly region: string | null
    readonly apiKey: string
    /** SDK 凭证字段：与 apiKey 同值，供 createLogSink 与 RDB 使用 */
    readonly accessKey: string
    readonly allowedCidrs: readonly string[] | null
    /** 积分服务网关地址与内部调用密钥；缺一则订单创建跳过积分计费 */
    readonly creditServiceUrl: string | null
    readonly creditInternalKey: string | null
}

let cachedConfig: OrderFunctionConfig | null = null

export function getConfig(): OrderFunctionConfig {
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
        allowedCidrs: readCidrs('ORDER_ALLOWED_CIDRS'),
        creditServiceUrl: readEnvString('CREDIT_SERVICE_URL'),
        creditInternalKey: readEnvString('CREDIT_INTERNAL_KEY'),
    }
    return cachedConfig
}

export function resetConfigForTest(): void {
    cachedConfig = null
}
