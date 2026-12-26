/**
 * 订单履约契约：声明订单状态机、明细、配送、佣金记录与商城结算的共享 DTO 与端点常量。
 * 复用约定：本模块只含类型与常量，端点路径含 /order 网关前缀；由 cloudfunctions/order 与 modules/order 共用。
 * 关键约束：订单号作为库存扣减与重试幂等键，状态机流转与后端 product_order_transition 一致；商城结算金额由服务端重算。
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
    AFTER_SALE_LIST: '/order/after-sale/list',
    AFTER_SALE_SUBMIT: '/order/after-sale/submit',
    AFTER_SALE_AUDIT: '/order/after-sale/audit',
    POS_POLICY_LIST: '/order/pos/policy/list',
    POS_POLICY_UPSERT: '/order/pos/policy/upsert',
    POS_CHECKOUT_PREVIEW: '/order/pos/checkout/preview',
    POS_AUTHORIZATION_REQUEST: '/order/pos/authorization/request',
    POS_AUTHORIZATION_DECIDE: '/order/pos/authorization/decide',
    TABLES_LIST: '/order/tables/list',
    TABLES_UPSERT: '/order/tables/upsert',
    TABLES_OPEN: '/order/tables/open',
    TABLES_ADD_ITEMS: '/order/tables/add-items',
    TABLES_MERGE: '/order/tables/merge',
    TABLES_CLEAR: '/order/tables/clear',
    TABLES_RESERVATION: '/order/tables/reservation',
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
    channel?: 'POS' | 'DELIVERY' | 'MALL'
    fulfillmentType?: 'express' | null
    addressSnapshot?: MallAddressSnapshot | null
    goodsAmountCents?: number
    freightFeeCents?: number
    itemCount?: number
    paidAt: string | null
    createdAt: string
    updatedAt: string
}

/** 商城订单收货快照：仅含收货必要信息 */
export interface MallAddressSnapshot {
    receiver: string
    phone: string
    region: string
    detail: string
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

/** 订单关联运单与轨迹摘要 */
export interface OrderDeliveryInfo {
    waybillNo: string | null
    provider: 'WECHAT_EXPRESS' | 'WECHAT_FLASH'
    status: string
    trackingJson: Record<string, unknown>
}

/** 订单详情 */
export interface OrderDetail extends OrderItem {
    shippedAt: string | null
    finishedAt: string | null
    items: OrderLineItem[]
    delivery?: OrderDeliveryInfo | null
    agentSale: AgentSaleItem | null
}

/** 订单列表查询入参 */
export interface OrderListInput {
    page?: number
    pageSize?: number
    status?: OrderStatus
    channel?: 'POS' | 'DELIVERY' | 'MALL'
    agentId?: number
    sceneId?: number
    keyword?: string
}

/** 订单创建入参：orderNo 作为库存扣减与重试幂等键 */
export interface OrderCreateInput {
    orderNo: string
    storeId?: number | null
    customerId?: number | null
    sceneId?: number | null
    agentId?: number | null
    sharerId?: number | null
    items: Array<{ skuId: number; quantity: number }>
    receiverName: string
    receiverPhone: string
    receiverAddr: string
    remark?: string | null
    channel?: 'POS' | 'DELIVERY' | 'MALL'
    fulfillmentType?: 'express' | null
    addressSnapshot?: MallAddressSnapshot | null
    goodsAmountCents?: number
    freightFeeCents?: number
}

/** 订单创建结果 */
export interface OrderCreateResult {
    id: number
    orderNo: string
    channel?: 'POS' | 'DELIVERY' | 'MALL'
    goodsAmountCents?: number
    freightFeeCents?: number
    totalAmountCents: number
    isIdempotent: boolean
}

/** MALL 场景短码解析结果：前端不传租户与门店 */
export interface MallSceneResolveResult {
    code: string
    codeType: 'MALL'
    tenantId: number
    storeId: number | null
    bizId: number | null
}

/** 商城结算试算入参：购物车仅本地缓存，地址按顾客归属校验 */
export interface MallCheckoutInput {
    sceneCode: string
    customerId: number
    storeId?: number
    addressId?: number
    address?: MallAddressSnapshot
    items: Array<{ skuId: number; quantity: number }>
}

/** 商城结算行：服务端重算的价格与库存快照，不含编码与成本 */
export interface MallCheckoutItem {
    spuId: number
    skuId: number
    spuTitle: string
    skuName: string
    priceCents: number
    quantity: number
    totalCents: number
    stock: number
}

/** 商城结算试算结果：商品金额 + 运费，优惠抵扣在会员能力接入后并入 */
export interface MallCheckoutResult {
    storeId: number
    channel: 'MALL'
    fulfillmentType: 'express'
    items: MallCheckoutItem[]
    goodsAmountCents: number
    freightFeeCents: number
    payableAmountCents: number
    addressSnapshot: MallAddressSnapshot
}

/** 商城下单入参：orderNo 承担幂等，tenantId 与 storeId 由场景码解析得出 */
export interface MallOrderCreateInput extends MallCheckoutInput {
    orderNo: string
    remark?: string | null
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
    channel?: 'POS' | 'DELIVERY' | 'MALL'
    agentId?: number
    sceneId?: number
    keyword?: string
}

/** 订单导出摘要项：不返回收货人、手机号、地址与备注 */
export interface OrderExportItem {
    id: number
    orderNo: string
    channel: 'POS' | 'DELIVERY' | 'MALL'
    sceneId: number | null
    agentId: number | null
    totalAmountCents: number
    paidAmountCents: number
    goodsAmountCents: number
    freightFeeCents: number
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

/** 对外公开端点：脱敏订单状态查询与商城结算/下单（租户与门店由 MALL 场景码解析） */
export const OrderPublicEndpoint = {
    STATUS: '/order/public/status',
    MALL_CHECKOUT: '/order/public/mall/checkout',
    MALL_ORDER_CREATE: '/order/public/mall/order/create',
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

/** 售后类型：仅退款与退货退款两类 */
export type AfterSaleType = 'REFUND_ONLY' | 'RETURN_REFUND'

/** 售后状态：待审核 / 已通过 / 已拒绝 */
export type AfterSaleStatus = 0 | 1 | 2

/** 售后单摘要 */
export interface AfterSaleItem {
    id: number
    orderId: number
    customerId: number
    type: AfterSaleType
    reason: string
    status: AfterSaleStatus
    refundAmountCents: number
    submitBy: string
    auditBy: string | null
    refundNo: string | null
    auditDiffJson: Record<string, unknown> | null
    createdAt: string
    auditedAt: string | null
}

/** 售后审核队列查询 */
export interface AfterSaleListInput {
    status?: AfterSaleStatus
    page?: number
    pageSize?: number
}

/** 售后审核队列结果 */
export interface AfterSaleListResult {
    items: AfterSaleItem[]
    total: number
    page: number
    pageSize: number
}

/** 售后申请入参：submitBy 为申请人账号标识 */
export interface AfterSaleSubmitInput {
    orderId: number
    customerId: number
    type: AfterSaleType
    reason: string
    submitBy?: string
}

/** 售后申请结果 */
export interface AfterSaleSubmitResult {
    id: number
    orderId: number
    type: AfterSaleType
    status: AfterSaleStatus
    refundAmountCents?: number
    isIdempotent: boolean
}

/** 售后审核入参：auditBy 须与 submitBy 不同 */
export interface AfterSaleAuditInput {
    id: number
    approved: boolean
    auditBy?: string
}

/** 售后审核结果 */
export interface AfterSaleAuditResult {
    id: number
    status: AfterSaleStatus
    refundNo?: string | null
    growthReverse?: number
    pointReverse?: number
    walletReverseCents?: number
    isIdempotent: boolean
}

/** 收银折扣权限配置 */
export interface PosDiscountPolicy {
    id: number
    storeId: number | null
    roleCode: string
    maxItemDiscountMilli: number
    maxOrderDiscountMilli: number
    maxRoundCents: number
    status: 0 | 1
}

/** 收银应付试算输入 */
export interface PosCheckoutPreviewInput {
    storeId?: number | null
    roleCode: string
    scanMode?: 'SCAN' | 'PRESENT'
    orderDiscountMilli?: number
    roundCents?: number
    items: Array<{ skuId: number; quantity: number; itemDiscountMilli?: number }>
}

/** 收银应付试算结果 */
export interface PosCheckoutPreviewResult {
    scanMode: 'SCAN' | 'PRESENT'
    goodsCents: number
    itemDiscountCents: number
    orderDiscountCents: number
    roundCents: number
    payableCents: number
    lines: Array<{
        skuId: number
        spuTitle: string
        priceCents: number
        quantity: number
        itemDiscountMilli: number
    }>
}
