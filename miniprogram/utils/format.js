/**
 * 端侧展示格式化工具：金额分转元、敏感信息脱敏、订单状态文案与日志文本清洗。
 * 复用约定：金额一律以服务端返回的分值为输入，端侧只做展示格式化，不参与价格计算。
 * 关键约束：日志与摘要必须经 sanitizeText 清除控制字符，禁止输出完整手机号或令牌。
 */

export function formatYuan(cents) {
    return (Number(cents || 0) / 100).toFixed(2)
}

export function maskPhone(phone) {
    const text = String(phone || '')
    return /^1\d{10}$/.test(text) ? `${text.slice(0, 3)}****${text.slice(7)}` : ''
}

export function sanitizeText(value, maxLength = 200) {
    return String(value ?? '')
        .split('')
        .map((char) => (char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 ? ' ' : char))
        .join('')
        .slice(0, maxLength)
}

export const ORDER_STATUS_LABEL = {
    PENDING_PAY: '待支付',
    PENDING_SHIP: '待发货',
    SHIPPED: '已发货',
    COMPLETED: '已完成',
    CANCELLED: '已取消',
    REFUNDING: '退款中',
    REFUNDED: '已退款',
}

export function orderStatusLabel(status) {
    return ORDER_STATUS_LABEL[status] || '未知状态'
}
