/**
 * 订单字典：声明订单七态、状态中文标签与五类订单渠道编码。
 * 复用约定：订单状态与渠道的唯一字典源，页面、云函数与契约统一从
 * @packages/shared-types/order 引用，禁止在业务文件中内联状态或渠道字符串。
 * 关键约束：状态码与数据库约束 ck_orders_status(1..7) 一致；渠道枚举固定五类，
 * 与订单表 channel 白名单及支付/履约链路保持一致，编码一经落库不得改名。
 */

/** 订单状态码集合：1 待付款 / 2 待发货 / 3 已发货 / 4 已完成 / 5 退款中 / 6 已退款 / 7 已取消 */
export const ORDER_STATUSES = [1, 2, 3, 4, 5, 6, 7] as const

/** 订单状态联合类型 */
export type OrderStatus = (typeof ORDER_STATUSES)[number]

/** 订单状态中文标签：与状态码一一对应 */
export const ORDER_STATUS_LABELS: Readonly<Record<OrderStatus, string>> = {
    1: '待付款',
    2: '待发货',
    3: '已发货',
    4: '已完成',
    5: '退款中',
    6: '已退款',
    7: '已取消',
}

/** 判断任意值是否为合法订单状态码 */
export function isOrderStatus(value: unknown): value is OrderStatus {
    return typeof value === 'number' && ORDER_STATUSES.some((status) => status === value)
}

/** 订单渠道集合：门店收银、点单、商城、外卖与收款接龙 */
export const ORDER_CHANNELS = ['POS', 'ORDERING', 'MALL', 'TAKEOUT', 'COLLECTION'] as const

/** 订单渠道联合类型 */
export type OrderChannel = (typeof ORDER_CHANNELS)[number]

/** 判断任意值是否为合法订单渠道 */
export function isOrderChannel(value: unknown): value is OrderChannel {
    return typeof value === 'string' && ORDER_CHANNELS.some((channel) => channel === value)
}
