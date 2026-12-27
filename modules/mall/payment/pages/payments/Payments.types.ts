/**
 * 支付记录页面类型：定义统一下单表单与状态标签。
 * 复用约定：统一下单仅接收订单 ID 与渠道，金额由服务端重算。
 * 关键约束：表单不提供金额字段，避免前端篡改金额。
 */

/** 统一下单表单 */
export interface UnifiedOrderFormData {
    orderId: number | null
    channel: 'WECHAT' | 'ALIPAY'
}

/** 统一下单表单默认值 */
export const INITIAL_UNIFIED_FORM: UnifiedOrderFormData = {
    orderId: null,
    channel: 'WECHAT',
}

/** 支付状态中文标签 */
export const PAYMENT_STATUS_LABELS: Readonly<Record<string, string>> = {
    PENDING: '待支付',
    PAYING: '支付中',
    PAID: '已支付',
    CLOSED: '已关闭',
    REFUNDED: '已退款',
    MANUAL_REVIEW: '人工审核',
}
