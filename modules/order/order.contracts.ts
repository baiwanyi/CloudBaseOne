/**
 * 订单履约契约：声明订单状态机、明细、配送与佣金记录的共享 DTO 与端点常量。
 * 复用约定：本模块只含类型与常量，端点路径含 /order 网关前缀；由 cloudfunctions/order 与 modules/order 共用。
 * 关键约束：订单号作为库存扣减与重试幂等键，状态机流转与后端 product_order_transition 一致。
 */
import type { OrderStatus } from '@packages/shared-types/order'

/** 订单履约端点相对路径 */
export const OrderEndpoint = {
    ORDERS_LIST: '/order/orders/list',
    ORDERS_GET: '/order/orders/get',
    ORDERS_CREATE: '/order/orders/create',
    ORDERS_TRANSITION: '/order/orders/transition',
    ORDERS_SHIP: '/order/orders/ship',
    ORDERS_EXPORT: '/order/orders/export',
} as const

/** 订单履约权限码 */
export const OrderPermission = {
    READ: 'order:read',
    UPDATE: 'order:update',
} as const

export type OrderEndpointValue = (typeof OrderEndpoint)[keyof typeof OrderEndpoint]

/** 订单列表项 */
export interface OrderItem {
    id: number
    orderNo: string
    storeId: number | null
    sceneId: number | null
    agentId: number | null
    sharerId: number | null
    totalAmountCents: number
    paidAmountCents: number
    status: OrderStatus
    receiverName: string
    receiverPhone: string
    receiverAddr: string
    remark: string | null
    itemCount?: number
    paidAt: string | null
    createdAt: string
    updatedAt: string
}

/** 订单明细行 */
export interface OrderLineItem {
    id: number
    spuId: number
    skuId: number
    spuTitle: string
    skuName: string
    priceCents: number
    quantity: number
    totalCents: number
}

/** 订单代理商佣金记录 */
export interface AgentSaleItem {
    agentId: number
    amountCents: number
    commissionRate: string
    commissionCents: number
    status: 0 | 1 | 2
}

/** 订单详情 */
export interface OrderDetail extends OrderItem {
    shippedAt: string | null
    finishedAt: string | null
    items: OrderLineItem[]
    agentSale: AgentSaleItem | null
}

/** 订单列表查询入参 */
export interface OrderListInput {
    page?: number
    pageSize?: number
    status?: OrderStatus
    agentId?: number
    sceneId?: number
    keyword?: string
}

/** 订单创建入参：orderNo 作为库存扣减与重试幂等键 */
export interface OrderCreateInput {
    orderNo: string
    storeId?: number | null
    sceneId?: number | null
    agentId?: number | null
    sharerId?: number | null
    items: Array<{ skuId: number; quantity: number }>
    receiverName: string
    receiverPhone: string
    receiverAddr: string
    remark?: string | null
}

/** 订单创建结果 */
export interface OrderCreateResult {
    id: number
    orderNo: string
    totalAmountCents: number
    isIdempotent: boolean
}

/** 订单状态流转入参 */
export interface OrderTransitionInput {
    id: number
    status: OrderStatus
    remark?: string | null
}

/** 订单分页列表结果 */
export interface OrderListResult {
    items: OrderItem[]
    total: number
    page: number
    pageSize: number
}

/** 订单发货结果：已发货且已有发货时间时幂等返回 */
export interface OrderShipResult {
    id: number
    status: 3
    shippedAt: string | null
    isIdempotent: boolean
}

/** 订单导出筛选入参：与列表筛选一致但不分页 */
export interface OrderExportInput {
    status?: OrderStatus
    agentId?: number
    sceneId?: number
    keyword?: string
}

/** 订单导出摘要项：不返回收货人、手机号、地址与备注 */
export interface OrderExportItem {
    id: number
    orderNo: string
    sceneId: number | null
    agentId: number | null
    totalAmountCents: number
    paidAmountCents: number
    status: OrderStatus
    itemCount: number
    paidAt: string | null
    shippedAt: string | null
    finishedAt: string | null
    createdAt: string
}

/** 订单导出结果：最多 1000 条，服务端写入导出审计 */
export interface OrderExportResult {
    items: OrderExportItem[]
    total: number
    exportedAt: string
}

/** 对外公开只读端点：供小程序查询脱敏订单状态 */
export const OrderPublicEndpoint = {
    STATUS: '/order/public/status',
} as const

/** 脱敏订单状态（不含收货人信息与归因字段） */
export interface PublicOrderStatus {
    orderNo: string
    status: OrderStatus
    statusLabel: string
    totalAmountCents: number
    paidAmountCents: number
    createdAt: string
    paidAt: string | null
    shippedAt: string | null
    finishedAt: string | null
    items: Array<{
        spuTitle: string
        skuName: string
        priceCents: number
        quantity: number
        totalCents: number
    }>
}
