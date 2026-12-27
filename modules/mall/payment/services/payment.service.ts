/**
 * 支付体系服务层：封装支付记录、统一下单、退款审批、对账与配置的会话鉴权调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /payment 端点，响应已由 V4 包络解包。
 * 关键约束：统一下单仅传 orderId 与 channel，金额由服务端重算；前端不持有任何支付密钥。
 */
import { requestWithTenant } from '@apps/utils'
import type {
    PaymentConfigItem,
    PaymentConfigUpdateInput,
    PaymentItem,
    PaymentListResult,
    PaymentQueryInput,
    ReconciliationListInput,
    ReconciliationListResult,
    ReconciliationResolveInput,
    ReconciliationResolveResult,
    RefundApplyInput,
    RefundAuditInput,
    RefundListResult,
    UnifiedOrderInput,
    UnifiedOrderResult,
} from '../../../../cloudfunctions/payment/payment.contracts'

/** 写入端点通用返回：资源 ID */
export interface PaymentIdResult {
    id: number
}

/** 网关支付查询结果 */
export interface PaymentGatewayQueryResult {
    outTradeNo: string
    gatewayStatus: string | null
    local: PaymentItem | null
}

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/payment', path, Object.fromEntries(Object.entries(body)))
}

export const paymentService = {
    listPayments: (input: {
        page: number
        pageSize: number
        status?: string
        channel?: string
        keyword?: string
    }): Promise<PaymentListResult> => call('/payments/list', input),
    getPayment: async (id: number): Promise<PaymentItem> => {
        const result = await call<{ item: PaymentItem }>('/payments/get', { id })
        return result.item
    },
    unifiedOrder: (input: UnifiedOrderInput): Promise<UnifiedOrderResult> => call('/payments/unified-order', input),
    queryOrder: (input: PaymentQueryInput): Promise<PaymentGatewayQueryResult> => call('/payments/query', input),
    listRefunds: (input: { page: number; pageSize: number; status?: string }): Promise<RefundListResult> =>
        call('/refunds/list', input),
    applyRefund: (input: RefundApplyInput): Promise<PaymentIdResult & { refundNo: string }> =>
        call('/refunds/apply', input),
    auditRefund: (input: RefundAuditInput): Promise<PaymentIdResult & { status: string; refundNo: string }> =>
        call('/refunds/audit', input),
    listReconciliation: (input: ReconciliationListInput): Promise<ReconciliationListResult> =>
        call('/reconciliation/list', input),
    resolveReconciliation: (input: ReconciliationResolveInput): Promise<ReconciliationResolveResult> =>
        call('/reconciliation/resolve', input),
    getConfig: async (): Promise<PaymentConfigItem> => {
        const result = await call<{ item: PaymentConfigItem }>('/config/get')
        return result.item
    },
    updateConfig: (input: PaymentConfigUpdateInput): Promise<{ tenantId: number }> => call('/config/update', input),
    timeoutClose: (limit = 100): Promise<{ closed: number }> => call('/internal/timeout-close', { limit }),
}
