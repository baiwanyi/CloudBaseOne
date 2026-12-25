/**
 * 订单页面类型：定义新建订单表单与状态机允许动作。
 * 复用约定：状态标签取自 @packages/contracts 的 OrderStatusLabels，与后端状态机一致。
 * 关键约束：取消与确认退款会联动库存回滚，动作列表须与后端 product_order_transition 对齐。
 */
import type { OrderStatus } from '../../order.contracts'

/** 新建订单表单数据 */
export interface OrderFormData {
    skuId: number | null
    quantity: number
    receiverName: string
    receiverPhone: string
    receiverAddr: string
    remark: string
}

/** 新建订单表单默认值 */
export const INITIAL_ORDER_FORM: OrderFormData = {
    skuId: null,
    quantity: 1,
    receiverName: '',
    receiverPhone: '',
    receiverAddr: '',
    remark: '',
}

/** 订单状态机允许的下一步动作 */
export const ORDER_ACTIONS: Readonly<Record<OrderStatus, Array<{ status: OrderStatus; label: string }>>> = {
    1: [
        { status: 2, label: '确认支付' },
        { status: 7, label: '取消订单' },
    ],
    2: [
        { status: 3, label: '发货' },
        { status: 5, label: '标记退款中' },
    ],
    3: [
        { status: 4, label: '完成' },
        { status: 5, label: '标记退款中' },
    ],
    4: [{ status: 5, label: '申请退款' }],
    5: [
        { status: 4, label: '驳回退款' },
        { status: 6, label: '确认退款' },
    ],
    6: [],
    7: [],
}
