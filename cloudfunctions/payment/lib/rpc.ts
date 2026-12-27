/**
 * 支付体系 RPC 端口：把支付域的 PostgREST 函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB 调用 public 下 SECURITY DEFINER 函数，RDB 显式 GATEWAY 接入；写入错误转 PaymentRequestError。
 * 关键约束：全部调用参数化传参、不拼接 SQL；写函数返回 {ok,data|code,message} 并在此统一解包。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { PaymentRequestError } from './response'
import type {
    PaymentConfigItem,
    PaymentConfigUpdateInput,
    PaymentItem,
    PaymentListResult,
    ReconciliationListResult,
    ReconciliationResolveInput,
    ReconciliationResolveResult,
    RefundApplyInput,
    RefundAuditInput,
    RefundListResult,
    UnifiedOrderInput,
    PublicPaymentStatus,
} from '../../../modules/payment/payment.contracts'
import type { PaymentFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    NOT_FOUND: 404,
    CONFLICT: 409,
    FORBIDDEN: 403,
    AMOUNT_MISMATCH: 422,
    VALIDATION: 400,
}

/** 解包 RPC 写结果 */
function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') throw new Error('RPC 写入返回结构异常')
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        throw new PaymentRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    return value.data as TData
}

/** 内部支付结果：含服务端金额与幂等标记 */
export interface PaymentWriteResult {
    paymentId: number
    outTradeNo: string
    amountCents: number
    channel: 'WECHAT' | 'ALIPAY'
    accessMode: 'MP_MERCHANT' | 'TENANT_MP_AUTH' | 'OWN_MCH'
    isExisting: boolean
}

/** 回调落账结果 */
export interface CallbackApplyResult {
    isIdempotent: boolean
    status: string
}

/** 退款审批结果 */
export interface RefundAuditResult {
    id: number
    status: 'AUDITED' | 'FAILED'
    refundNo: string
    outTradeNo: string
    amountCents: number
    totalAmountCents: number
}

/** RPC 调用端口 */
export interface PaymentRpc {
    unifiedOrder(tenantId: number, input: UnifiedOrderInput): Promise<PaymentWriteResult>
    callbackApply(tenantId: number, payload: Record<string, unknown>): Promise<CallbackApplyResult>
    refundApply(
        tenantId: number,
        input: RefundApplyInput & { applyBy: string | null },
    ): Promise<{ id: number; refundNo: string }>
    refundAudit(tenantId: number, input: RefundAuditInput & { auditBy: string }): Promise<RefundAuditResult>
    refundCallbackApply(tenantId: number, payload: Record<string, unknown>): Promise<{ isIdempotent: boolean }>
    timeoutClose(tenantId: number, limit: number): Promise<{ closed: number }>
    paymentList(tenantId: number, query: Record<string, unknown>): Promise<PaymentListResult>
    paymentGet(tenantId: number, paymentId: number): Promise<PaymentItem | null>
    refundList(tenantId: number, query: Record<string, unknown>): Promise<RefundListResult>
    reconciliationList(tenantId: number, query: Record<string, unknown>): Promise<ReconciliationListResult>
    reconciliationResolve(
        tenantId: number,
        input: ReconciliationResolveInput & { operator: string },
    ): Promise<ReconciliationResolveResult>
    configGet(tenantId: number): Promise<PaymentConfigItem | null>
    configUpdate(
        tenantId: number,
        input: PaymentConfigUpdateInput & { updatedBy: string },
    ): Promise<{ tenantId: number }>
    publicStatus(tenantId: number, outTradeNo: string): Promise<PublicPaymentStatus | null>
    customerOrderId(tenantId: number, customerId: number, orderNo: string): Promise<number | null>
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCloudBaseRpc(config: PaymentFunctionConfig): PaymentRpc {
    let cachedRdb: RdbService | null = null
    const getRdb = (): RdbService => {
        if (cachedRdb === null) {
            const app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                accessKey: config.apiKey,
                endPointMode: 'GATEWAY',
            })
            cachedRdb = new RdbService(app)
        }
        return cachedRdb
    }
    const call = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
        const response = await getRdb().rpc<unknown>(fn, args)
        if (response.error !== null) {
            const message = response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`
            throw new Error(message)
        }
        return response.data
    }
    const read = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> => {
        const value = await call(fn, args)
        if (value === null || value === undefined) throw new Error(`RPC ${fn} 返回空结果`)
        return value as TData
    }
    const readNullable = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData | null> => {
        const value = await call(fn, args)
        return (value === null || value === undefined ? null : value) as TData | null
    }
    const write = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> =>
        expectWrite<TData>(await call(fn, args))

    return {
        publicStatus: (tenantId, outTradeNo) =>
            readNullable('payment_public_status', { p_tenant_id: tenantId, p_out_trade_no: outTradeNo }),
        unifiedOrder: (tenantId, input) => write('payment_unified_order', { p_tenant_id: tenantId, p_payload: input }),
        callbackApply: (tenantId, payload) =>
            write('payment_callback_apply', { p_tenant_id: tenantId, p_payload: payload }),
        refundApply: (tenantId, input) => write('payment_refund_apply', { p_tenant_id: tenantId, p_payload: input }),
        refundAudit: (tenantId, input) => write('payment_refund_audit', { p_tenant_id: tenantId, p_payload: input }),
        refundCallbackApply: (tenantId, payload) =>
            write('payment_refund_callback_apply', { p_tenant_id: tenantId, p_payload: payload }),
        timeoutClose: (tenantId, limit) => write('payment_timeout_close', { p_tenant_id: tenantId, p_limit: limit }),
        paymentList: (tenantId, query) => read('payment_list', { p_tenant_id: tenantId, p_query: query }),
        paymentGet: (tenantId, paymentId) =>
            readNullable('payment_get', { p_tenant_id: tenantId, p_payment_id: paymentId }),
        refundList: (tenantId, query) => read('refund_list', { p_tenant_id: tenantId, p_query: query }),
        reconciliationList: (tenantId, query) => read('reconciliation_list', { p_tenant_id: tenantId, p_query: query }),
        reconciliationResolve: (tenantId, input) =>
            write('reconciliation_resolve', {
                p_tenant_id: tenantId,
                p_id: input.id,
                p_status: input.status,
                p_operator: input.operator,
                p_note: input.note ?? null,
            }),
        configGet: (tenantId) => readNullable('payment_config_get', { p_tenant_id: tenantId }),
        configUpdate: (tenantId, input) => write('payment_config_update', { p_tenant_id: tenantId, p_payload: input }),
        customerOrderId: async (tenantId, customerId, orderNo) => {
            const value = await readNullable<number>('mall_customer_order_id', {
                p_tenant_id: tenantId,
                p_customer_id: customerId,
                p_order_no: orderNo,
            })
            return typeof value === 'number' && Number.isSafeInteger(value) ? value : null
        },
    }
}
