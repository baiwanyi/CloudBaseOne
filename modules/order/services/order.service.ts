/**
 * 订单履约服务层：封装订单列表、详情、创建与状态机流转的会话鉴权调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /order 端点，响应已由 V4 包络解包。
 * 关键约束：订单号作为库存扣减与重试幂等键，本服务不维护认证状态。
 */
import { requestWithTenant } from '@apps/utils'
import type { ProductStockLookupResult } from '../../product/product.contracts'
import type {
    OrderCreateInput,
    OrderCreateResult,
    OrderDetail,
    OrderListInput,
    OrderTransitionInput,
    OrderListResult,
} from '../order.contracts'
import { ProductEndpoint } from '../../product/product.contracts'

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
    /** 跨模块只读查询商品库存，用于新建订单时解析 SKU 所属 SPU */
    lookupStock: (input: { skuId?: number; code?: string }): Promise<ProductStockLookupResult> =>
        requestWithTenant<ProductStockLookupResult>('/product', ProductEndpoint.STOCK_LOOKUP, input),
}
