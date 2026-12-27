/**
 * 支付体系契约：声明支付单、退款单、回调事件、对账与商户配置的共享 DTO 与端点常量。
 * 复用约定：本模块只含类型与常量，端点路径含 /payment 网关前缀；由 cloudfunctions/payment 与 modules/mall/payment 共用。
 * 关键约束：金额统一以整数分传输；统一下单只接受 orderId，拒绝任何金额字段；前端不持有任何支付凭证。
 */

/** 支付体系权限码 */
export const PaymentPermission = {
    READ: 'payment:read',
    UPDATE: 'payment:update',
} as const

/** 支付体系端点相对路径 */
export const PaymentEndpoint = {
    PAYMENTS_LIST: '/payment/payments/list',
    PAYMENT_GET: '/payment/payments/get',
    UNIFIED_ORDER: '/payment/payments/unified-order',
    QUERY_ORDER: '/payment/payments/query',
    REFUNDS_LIST: '/payment/refunds/list',
    REFUND_APPLY: '/payment/refunds/apply',
    REFUND_AUDIT: '/payment/refunds/audit',
    RECONCILIATION_LIST: '/payment/reconciliation/list',
    RECONCILIATION_RESOLVE: '/payment/reconciliation/resolve',
    CONFIG_GET: '/payment/config/get',
    CONFIG_UPDATE: '/payment/config/update',
    TIMEOUT_CLOSE: '/payment/internal/timeout-close',
    PAY_CALLBACK: '/payment/callbacks/pay',
    REFUND_CALLBACK: '/payment/callbacks/refund',
} as const

export type PaymentEndpointValue = (typeof PaymentEndpoint)[keyof typeof PaymentEndpoint]

/** 支付渠道 */
export type PaymentChannel = 'WECHAT' | 'ALIPAY'

/** 支付子状态（与订单状态分维度记录） */
export type PaymentStatus = 'PENDING' | 'PAYING' | 'PAID' | 'CLOSED' | 'REFUNDED' | 'MANUAL_REVIEW'

/** 接入方式：服务商小程序 / 第三方授权 / 自有商户号直连 */
export type PaymentAccessMode = 'MP_MERCHANT' | 'TENANT_MP_AUTH' | 'OWN_MCH'

/** 退款状态 */
export type RefundStatus = 'APPLY' | 'AUDITED' | 'SUCCESS' | 'FAILED'

/** 结算账户状态 */
export type SettlementStatus = 'PENDING_VERIFY' | 'ACTIVE' | 'UNBOUND'

/** 支付单 */
export interface PaymentItem {
    id: number
    orderId: number
    orderNo: string
    channel: PaymentChannel
    accessMode: PaymentAccessMode
    outTradeNo: string
    transactionId: string | null
    amountCents: number
    status: PaymentStatus
    rawCallbackHash: string | null
    paidAt: string | null
    createdAt: string
    updatedAt: string
}

/** 支付记录分页结果 */
export interface PaymentListResult {
    items: PaymentItem[]
    total: number
    page: number
    pageSize: number
}

/** 统一下单入参：仅接受订单 ID 与渠道 */
export interface UnifiedOrderInput {
    orderId: number
    channel?: PaymentChannel
}

/** 统一下单结果：支付参数由服务端生成，前端不持有密钥 */
export interface UnifiedOrderResult {
    paymentId: number
    outTradeNo: string
    amountCents: number
    channel: PaymentChannel
    accessMode: PaymentAccessMode
    prepayId: string | null
    codeUrl: string | null
    payParams: Record<string, string> | null
}

/** 支付查询入参 */
export interface PaymentQueryInput {
    outTradeNo: string
}

/** 退款单 */
export interface RefundItem {
    id: number
    orderId: number
    paymentId: number
    refundNo: string
    amountCents: number
    reason: string
    status: RefundStatus
    applyBy: string | null
    auditBy: string | null
    createdAt: string
    refundedAt: string | null
}

/** 退款分页结果 */
export interface RefundListResult {
    items: RefundItem[]
    total: number
    page: number
    pageSize: number
}

/** 退款申请入参 */
export interface RefundApplyInput {
    paymentId: number
    amountCents: number
    reason: string
}

/** 退款审批入参：申请人与审批人必须不同账号 */
export interface RefundAuditInput {
    id: number
    approved: boolean
    remark?: string | null
}

/** 对账差异处理状态 */
export type ReconciliationStatus = 'OPEN' | 'RESOLVED' | 'IGNORED'

export const RECONCILIATION_STATUS_LABELS: Readonly<Record<ReconciliationStatus, string>> = {
    OPEN: '待处理',
    RESOLVED: '已处理',
    IGNORED: '已忽略',
}

/** 对账差异项（金额单位：分） */
export interface ReconciliationItem {
    id: number
    date: string
    channel: PaymentChannel
    orderNo: string
    gatewayAmountCents: number
    localAmountCents: number
    diffType: string
    status: ReconciliationStatus
    resolvedAt: string | null
    resolvedBy: string | null
    note: string | null
    createdAt: string
}

/** 对账差异列表结果 */
export interface ReconciliationListResult {
    items: ReconciliationItem[]
    total: number
    page: number
    pageSize: number
}

/** 对账差异查询入参 */
export interface ReconciliationListInput {
    page?: number
    pageSize?: number
    status?: ReconciliationStatus
}

/** 对账差异处理入参：仅待处理项可标记为已处理或已忽略 */
export interface ReconciliationResolveInput {
    id: number
    status: 'RESOLVED' | 'IGNORED'
    note?: string | null
}

/** 对账差异处理结果 */
export interface ReconciliationResolveResult {
    id: number
    status: ReconciliationStatus
    resolvedAt: string | null
    resolvedBy: string | null
    note: string | null
    isIdempotent: boolean
}

/** 租户支付接入配置（仅掩码字段，不含完整卡号与密钥） */
export interface PaymentConfigItem {
    tenantId: number
    accessMode: PaymentAccessMode
    mchIdMasked: string | null
    bankCardLast4: string | null
    bankName: string | null
    settlementStatus: SettlementStatus
    authorizedAt: string | null
    updatedBy: string | null
    updatedAt: string
}

/** 支付接入配置更新入参：变更需二次确认 */
export interface PaymentConfigUpdateInput {
    accessMode: PaymentAccessMode
    bankCardLast4?: string | null
    bankName?: string | null
    settlementStatus?: SettlementStatus
    isConfirmed: boolean
}

/** 回调应答（微信支付约定） */
export interface PaymentCallbackResult {
    code: 'SUCCESS' | 'FAIL'
    message: string
}

/** 对外公开只读端点：供小程序查询脱敏支付状态 */
export const PaymentPublicEndpoint = {
    STATUS: '/payment/public/status',
} as const

/** 脱敏支付状态（不含交易号、回调摘要与配置） */
export interface PublicPaymentStatus {
    outTradeNo: string
    status: PaymentStatus
    amountCents: number
    paidAt: string | null
    createdAt: string
}
