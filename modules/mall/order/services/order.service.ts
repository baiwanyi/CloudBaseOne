/**
 * 订单履约服务层：封装订单列表、详情、创建与状态机流转的会话鉴权调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /order 端点，响应已由 V4 包络解包。
 * 关键约束：订单号作为库存扣减与重试幂等键，本服务不维护认证状态。
 */
import { requestWithTenant } from '@apps/utils'
import type {
    AfterSaleAuditInput,
    AfterSaleAuditResult,
    AfterSaleListInput,
    AfterSaleListResult,
    OrderCreateInput,
    OrderCreateResult,
    OrderDetail,
    OrderExportInput,
    OrderExportResult,
    OrderListInput,
    OrderListResult,
    OrderShipResult,
    OrderTransitionInput,
} from '../../../../cloudfunctions/order/order.contracts'

/** 写入端点通用返回：资源 ID */
export interface OrderIdResult {
    id: number
}

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/order', path, Object.fromEntries(Object.entries(body)))
}

export const orderService = {
    listOrders: (input: OrderListInput): Promise<OrderListResult> => call('/orders/list', input),
    getOrder: async (id: number): Promise<OrderDetail> => {
        const result = await call<{ item: OrderDetail }>('/orders/get', { id })
        return result.item
    },
    createOrder: (input: OrderCreateInput): Promise<OrderCreateResult> => call('/orders/create', input),
    transitionOrder: (input: OrderTransitionInput): Promise<OrderIdResult> => call('/orders/transition', input),
    shipOrder: (id: number): Promise<OrderShipResult> => call('/orders/ship', { id }),
    exportOrders: (input: OrderExportInput): Promise<OrderExportResult> => call('/orders/export', input),
    listAfterSales: (input: AfterSaleListInput): Promise<AfterSaleListResult> => call('/after-sale/list', input),
    auditAfterSale: (input: AfterSaleAuditInput): Promise<AfterSaleAuditResult> => call('/after-sale/audit', input),
}
