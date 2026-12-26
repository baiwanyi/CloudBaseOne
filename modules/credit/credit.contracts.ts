/**
 * 租户积分计费契约：声明积分发放/消费预留/提交/回滚与管理面端点、权限码与 DTO。
 * 复用约定：本模块只含类型与常量，端点路径含 /credit 网关前缀；由 cloudfunctions/credit 与前端共用。
 * 关键约束：业务只提交事件类型与用量，积分数量与单价由服务端计算；DTO 不暴露内部批次 ID 与租户信息。
 */

/** 积分计费端点相对路径 */
export const CreditEndpoint = {
    INTERNAL_GRANT: '/credit/internal/grant',
    INTERNAL_RESERVE: '/credit/internal/reserve',
    INTERNAL_COMMIT: '/credit/internal/commit',
    INTERNAL_ROLLBACK: '/credit/internal/rollback',
    INTERNAL_PACK: '/credit/internal/pack',
    INTERNAL_RECONCILE: '/credit/internal/reconcile',
    ADMIN_BALANCE: '/credit/admin/balance',
    ADMIN_POLICY_GET: '/credit/admin/policy/get',
    ADMIN_POLICY_UPSERT: '/credit/admin/policy/upsert',
    ADMIN_PRICE_CATALOG_LIST: '/credit/admin/price-catalog/list',
    ADMIN_PACKS_LIST: '/credit/admin/packs/list',
    ADMIN_CAMPAIGN_LIST: '/credit/admin/campaign/list',
    ADMIN_CAMPAIGN_CLAIM: '/credit/admin/campaign/claim',
    ADMIN_LEDGER_LIST: '/credit/admin/ledger/list',
    ADMIN_TREND: '/credit/admin/trend',
    ADMIN_EXPORT: '/credit/admin/export',
    ADMIN_LEDGER_PLATFORM: '/credit/admin/ledger-platform',
    INTERNAL_CAMPAIGN_CLAIM: '/credit/internal/campaign/claim',
} as const

export type CreditEndpointValue = (typeof CreditEndpoint)[keyof typeof CreditEndpoint]

/** 积分计费权限码 */
export const CreditPermission = {
    READ: 'credit:read',
    MANAGE: 'credit:manage',
} as const

/** 发放来源 */
export type CreditSource = 'SUBSCRIPTION' | 'CAMPAIGN' | 'PACK' | 'COMPENSATION' | 'MIGRATION'

/** 余额不足策略 */
export type CreditShortfallStrategy = 'STRICT' | 'DEGRADED' | 'GRACE'

/** 不足策略展示标签 */
export const CREDIT_SHORTFALL_LABELS: Readonly<Record<CreditShortfallStrategy, string>> = {
    STRICT: '严格拒绝',
    GRACE: '允许透支',
    DEGRADED: '降级放行',
}

/** 消费记录状态 */
export type CreditConsumeStatus = 'AUTH' | 'COMMIT' | 'ROLLBACK'

/** 预留结果状态：SKIPPED 表示租户已关闭计费不扣费 */
export type CreditReserveStatus = CreditConsumeStatus | 'SKIPPED'

/** 余额概览：白名单字段 */
export interface CreditBalanceDto {
    available: number
    frozen: number
    consumedThisMonth: number
    updatedAt: string | null
}

/** 租户积分策略 */
export interface CreditPolicyDto {
    enabled: boolean
    shortfallStrategy: CreditShortfallStrategy
    overdraftLimit: number
    alertThresholds: number[]
    priceMultipliers: Record<string, number>
    updatedAt: string | null
}

/** 策略更新入参：未提供字段保持原值 */
export interface CreditPolicyUpsertInput {
    enabled?: boolean
    shortfallStrategy?: CreditShortfallStrategy
    overdraftLimit?: number
    alertThresholds?: number[]
    priceMultipliers?: Record<string, number>
}

/** 内部发放入参 */
export interface CreditGrantInput {
    source: CreditSource
    amount: number
    idempotencyKey: string
    expiresAt?: number
    refId?: string
    detail?: Record<string, unknown>
}

/** 内部发放结果 */
export interface CreditGrantResult {
    grantId: number
    source: CreditSource
    amount: number
    remaining: number
    expiresAt: string | null
    available?: number
    isIdempotent: boolean
}

/** 内部消费预留入参：不接收积分数量或单价 */
export interface CreditReserveInput {
    eventType: string
    units: number
    idempotencyKey: string
    refId?: string
}

/** 内部消费预留结果 */
export interface CreditReserveResult {
    consumptionId: number | null
    status: CreditReserveStatus
    eventType: string
    units: number
    unitPrice: number
    amount: number
    available?: number
    frozen?: number
    isIdempotent: boolean
}

/** 提交/回滚定位入参：消费记录 ID 与幂等键至少提供一个 */
export interface CreditConsumeIdentifyInput {
    consumptionId?: number
    idempotencyKey?: string
}

/** 内部提交结果 */
export interface CreditCommitResult {
    consumptionId: number
    status: 'COMMIT'
    amount: number
    charged?: number
    shortfall?: number
    available?: number
    frozen?: number
    isIdempotent: boolean
}

/** 内部回滚结果 */
export interface CreditRollbackResult {
    consumptionId: number
    status: 'ROLLBACK'
    amount: number
    available?: number
    frozen?: number
    isIdempotent: boolean
}

/** 功能单价目录项 */
export interface CreditPriceCatalogItem {
    eventType: string
    baseCredits: number
    complexityFactorMilli: number
    status: number
    updatedAt: string
}

export interface CreditPriceCatalogListResult {
    items: CreditPriceCatalogItem[]
}

/** 加量包目录项 */
export interface CreditPackItem {
    code: string
    name: string
    amount: number
    priceCents: number
    validityDays: number
    minTier: string
    status: number
}

export interface CreditPackListResult {
    items: CreditPackItem[]
}

/** 加量包发放入参：编码取自加量包目录，积分数量与有效期由服务端计算 */
export interface CreditPackApplyInput {
    packCode: string
    idempotencyKey: string
    refId?: string
}

/** 对账差异项 */
export interface CreditReconcileIssue {
    code: string
    message: string
    expected: number
    actual: number
}

/** 积分对账结果 */
export interface CreditReconcileResult {
    tenantId: number
    checkedAt: string
    consistent: boolean
    account: { available: number; frozen: number }
    ledgerDeltaSum: number
    pendingReserveAmount: number
    issues: CreditReconcileIssue[]
}
