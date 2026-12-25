/**
 * 仪表盘监控与云开发信息契约，定义网关指标快照和 CloudBase 套餐用量 DTO。
 * 复用约定：前后端共用同一份类型，后端只输出白名单字段，前端按契约渲染小部件。
 * 关键约束：DTO 不含任何密钥、令牌或上游原始响应；凭据缺失时以 isLive=false 标识降级快照。
 */
export interface SlowRequest {
    readonly requestId: string
    readonly timestamp: number
    readonly path: string
    readonly method: string
    readonly durationMs: number
}

export interface StatusBreakdown {
    readonly '2xx': number
    readonly '4xx': number
    readonly '5xx': number
}

export interface MetricsSnapshot {
    readonly totalRequests: number
    readonly currentQPS: number
    readonly activeRequests: number
    readonly statusBreakdown: StatusBreakdown
    readonly errorRate: number
    readonly latencyP50: number
    readonly latencyP90: number
    readonly latencyP95: number
    readonly latencyP99: number
    readonly rateLimited: number
    readonly unauthorized: number
    readonly uptime: number
    readonly memoryUsageMB: number
    readonly slowRequests: readonly SlowRequest[]
}

export interface CloudbaseModuleCredits {
    readonly module: string
    readonly label: string
    readonly credits: number
}

export interface CloudbaseStorageUsage {
    /** 云存储已用容量（MB），不可用时为 null */
    readonly usedMB: number | null
    /** 容量是否来自管理 API 真实数据 */
    readonly isLive: boolean
}

export interface CloudbaseInfoData {
    readonly env: {
        readonly alias: string
        readonly maskedEnvId: string
        readonly status: string
        readonly region: string
        readonly packageId: string
        readonly packageName: string
    }
    readonly billing: {
        readonly packageFee: number
        readonly expireTime: string
        readonly isAutoRenew: boolean
    }
    readonly credits: {
        readonly periodStart: string
        readonly periodEnd: string
        readonly quota: number
        readonly packageUsed: number
        readonly packageResourceUsed: number
        readonly overage: number
        readonly historyUsed: number
        readonly remaining: number
        readonly isOverQuota: boolean
        readonly modules: readonly CloudbaseModuleCredits[]
    }
    readonly storage: CloudbaseStorageUsage
    readonly isLive: boolean
    readonly fetchedAt: number
}
