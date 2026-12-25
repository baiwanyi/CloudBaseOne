/**
 * 订单履约契约：声明订单状态机、明细、配送与佣金记录的共享 DTO 与端点常量。
 * 复用约定：本模块只含类型与常量，端点路径含 /order 网关前缀；由 cloudfunctions/order 与 modules/order 共用。
 * 关键约束：订单号作为库存扣减与重试幂等键，状态机流转与后端 product_order_transition 一致。
 */

/** 订单履约端点相对路径 */
export const OrderEndpoint = {
    ORDERS_LIST: '/order/orders/list',
    ORDERS_GET: '/order/orders/get',
    ORDERS_CREATE: '/order/orders/create',
    ORDERS_TRANSITION: '/order/orders/transition',
} as const

/** 订单履约权限码 */
export const OrderPermission = {
    READ: 'order:read',
    UPDATE: 'order:update',
} as const

export type OrderEndpointValue = (typeof OrderEndpoint)[keyof typeof OrderEndpoint]

/** 订单状态：1=待付款 2=待发货 3=已发货 4=已完成 5=退款中 6=已退款 7=已取消 */
export type OrderStatus = 1 | 2 | 3 | 4 | 5 | 6 | 7

/** 订单状态中文标签 */
export const OrderStatusLabels: Readonly<Record<OrderStatus, string>> = {
    1: '待付款',
    2: '待发货',
    3: '已发货',
    4: '已完成',
    5: '退款中',
    6: '已退款',
    7: '已取消',
}

/** 订单列表项 */
export interface OrderItem {
    id: number
    orderNo: string
    sceneId: number | null
    agentId: number | null
    sharerId: number | null
    totalAmount: string
    paidAmount: string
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
    price: string
    quantity: number
    total: string
}

/** 订单代理商佣金记录 */
export interface AgentSaleItem {
    agentId: number
    amount: string
    commissionRate: string
    commission: string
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
    sceneId?: number | null
    agentId?: number | null
    sharerId?: number | null
    items: Array<{ spuId: number; skuId: number; quantity: number }>
    receiverName: string
    receiverPhone: string
    receiverAddr: string
    remark?: string | null
}

/** 订单创建结果 */
export interface OrderCreateResult {
    id: number
    orderNo: string
    totalAmount: string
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

/** 对外公开只读端点：供小程序查询脱敏订单状态 */
export const OrderPublicEndpoint = {
    STATUS: '/order/public/status',
} as const

/** 脱敏订单状态（不含收货人信息与归因字段） */
export interface PublicOrderStatus {
    orderNo: string
    status: OrderStatus
    statusLabel: string
    totalAmount: string
    paidAmount: string
    createdAt: string
    paidAt: string | null
    shippedAt: string | null
    finishedAt: string | null
    items: Array<{
        spuTitle: string
        skuName: string
        price: string
        quantity: number
        total: string
    }>
}
