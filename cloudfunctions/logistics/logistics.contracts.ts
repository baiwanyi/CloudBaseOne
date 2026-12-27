/**
 * 物流模块契约：声明物流账号、运单与打印记录的端点、权限码与 DTO。
 * 复用约定：本模块只含类型与常量，端点路径含 /logistics 网关前缀；由 cloudfunctions/logistics 与 modules/mall/mall/logistics 共用。
 * 关键约束：账号响应仅返回脱敏账号，不返回凭证密文；运单状态限定枚举，打印尺寸走白名单。
 */

/** 物流端点相对路径 */
export const LogisticsEndpoint = {
    ACCOUNTS_LIST: '/logistics/accounts/list',
    ACCOUNTS_UPSERT: '/logistics/accounts/upsert',
    ACCOUNTS_UNBIND: '/logistics/accounts/unbind',
    DELIVERIES_LIST: '/logistics/deliveries/list',
    DELIVERY_GET: '/logistics/deliveries/get',
    DELIVERY_CREATE: '/logistics/deliveries/create',
    DELIVERY_TRANSITION: '/logistics/deliveries/transition',
    PRINT_RECORDS_LIST: '/logistics/print/records/list',
    PRINT_RECORD_CREATE: '/logistics/print/records/create',
    CALLBACK: '/logistics/callback',
} as const

export type LogisticsEndpointValue = (typeof LogisticsEndpoint)[keyof typeof LogisticsEndpoint]

/** 物流模块权限码 */
export const LogisticsPermission = {
    READ: 'logistics:read',
    UPDATE: 'logistics:update',
} as const

/** 物流服务商 */
export type LogisticsProvider = 'WECHAT_EXPRESS' | 'WECHAT_FLASH'

export const LOGISTICS_PROVIDER_LABELS: Readonly<Record<LogisticsProvider, string>> = {
    WECHAT_EXPRESS: '微信物流助手',
    WECHAT_FLASH: '微信即时配送',
}

/** 履约方式 */
export type FulfillmentType = 'EXPRESS' | 'INSTANT' | 'PICKUP' | 'DINE_IN'

/** 运单状态 */
export type DeliveryStatus =
    | 'CREATED'
    | 'PRINTED'
    | 'PICKED'
    | 'IN_TRANSIT'
    | 'DELIVERED'
    | 'CANCELLED'
    | 'REORDERED'
    | 'PRE_ORDER'
    | 'WAITING_ACCEPT'
    | 'ACCEPTED'
    | 'DELIVERING'
    | 'FINISHED'
    | 'EXCEPTION'
    | 'RETURN_CONFIRMED'

export const DELIVERY_STATUS_LABELS: Readonly<Record<DeliveryStatus, string>> = {
    CREATED: '已创建',
    PRINTED: '已打单',
    PICKED: '已揽收/已取货',
    IN_TRANSIT: '运输中',
    DELIVERED: '已签收',
    CANCELLED: '已取消',
    REORDERED: '已重新下单',
    PRE_ORDER: '预下单',
    WAITING_ACCEPT: '待接单',
    ACCEPTED: '已接单',
    DELIVERING: '配送中',
    FINISHED: '已完成',
    EXCEPTION: '配送异常',
    RETURN_CONFIRMED: '退回已确认',
}

/** 打印尺寸白名单 */
export type PrintSize = '76x130' | '100x150' | 'A4'

/** 物流账号项（脱敏） */
export interface LogisticsAccountItem {
    id: number
    provider: LogisticsProvider
    courierCode: string
    accountNoMasked: string
    status: 0 | 1
    updatedAt: string
}

/** 账号绑定入参：credential 为原始凭证文本，云函数内加密后落库 */
export interface LogisticsAccountUpsertInput {
    provider: LogisticsProvider
    courierCode?: string
    accountNo: string
    credential: string
    status?: 0 | 1
}

/** 账号绑定结果 */
export interface LogisticsAccountUpsertResult {
    id: number
    provider: LogisticsProvider
    courierCode: string
    accountNoMasked: string
    status: 0 | 1
}

/** 运单项 */
export interface DeliveryItem {
    id: number
    orderId: number
    storeId: number | null
    fulfillmentType: FulfillmentType
    provider: LogisticsProvider
    waybillNo: string | null
    flashOrderNo: string | null
    courierCode: string | null
    status: DeliveryStatus
    createdAt: string
    updatedAt: string
}

/** 运单详情（含轨迹快照） */
export interface DeliveryDetail extends DeliveryItem {
    tracking: Record<string, unknown>
}

/** 运单列表入参 */
export interface DeliveryListInput {
    page?: number
    pageSize?: number
    orderId?: number
    status?: DeliveryStatus
    provider?: LogisticsProvider
    keyword?: string
}

/** 运单分页结果 */
export interface DeliveryListResult {
    items: DeliveryItem[]
    total: number
    page: number
    pageSize: number
}

/** 运单创建入参：快递需 waybillNo，即时配送需 flashOrderNo */
export interface DeliveryCreateInput {
    orderId: number
    fulfillmentType?: FulfillmentType
    provider: LogisticsProvider
    waybillNo?: string | null
    flashOrderNo?: string | null
    courierCode?: string | null
}

/** 运单创建结果 */
export interface DeliveryCreateResult {
    deliveryId: number
    orderId: number
    provider: LogisticsProvider
    fulfillmentType: FulfillmentType
    waybillNo: string | null
    flashOrderNo: string | null
    status: DeliveryStatus
}

/** 运单状态流转入参 */
export interface DeliveryTransitionInput {
    id: number
    status: DeliveryStatus
    tracking?: Record<string, unknown> | null
}

/** 运单状态流转结果 */
export interface DeliveryTransitionResult {
    id: number
    status: DeliveryStatus
    isIdempotent: boolean
}

/** 打印记录项 */
export interface PrintRecordItem {
    id: number
    waybillNo: string
    printSize: PrintSize
    printTemplate: string
    operatorId: string | null
    status: 'SUCCESS' | 'FAILED'
    batchId: string | null
    printedAt: string
}

/** 打印记录创建结果 */
export interface PrintRecordCreateResult {
    id: number
    waybillNo: string
    printSize: PrintSize
    printTemplate: string
    status: 'SUCCESS' | 'FAILED'
    batchId: string | null
    printedAt: string
}

/** 打印记录查询入参 */
export interface PrintRecordListInput {
    page?: number
    pageSize?: number
    waybillNo?: string
    status?: 'SUCCESS' | 'FAILED'
}

/** 打印记录分页结果 */
export interface PrintRecordListResult {
    items: PrintRecordItem[]
    total: number
    page: number
    pageSize: number
}

/** 物流回调入参：验签通过的轨迹/状态推送（waybillNo 与 flashOrderNo 至少一个） */
export interface LogisticsCallbackInput {
    waybillNo?: string
    flashOrderNo?: string
    eventId?: string
    status?: DeliveryStatus
    tracking?: Record<string, unknown>
}

/** 物流回调应答：只回执接收与幂等结果，不返回租户或运单内部标识 */
export interface LogisticsCallbackResult {
    received: boolean
    ignored: boolean
    isIdempotent: boolean
}
