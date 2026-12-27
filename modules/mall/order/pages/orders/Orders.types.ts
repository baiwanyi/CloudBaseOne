/**
 * 订单页面类型：定义新建订单表单、状态机允许动作与导出 CSV 生成。
 * 复用约定：状态字典取自 ../../../../cloudfunctions/order/order.types，金额格式化复用整数分工具，导出项取自 order.contracts。
 * 关键约束：动作列表须与后端 order_transition 白名单一致；发货走独立 ship 端点，退款流转由支付退款审批驱动。
 */
import { formatCentsToYuan } from '@packages/fn/amount'
import type { OrderExportItem } from '../../../../../cloudfunctions/order/order.contracts'
import { ORDER_STATUS_LABELS, type OrderStatus } from '../../../../../cloudfunctions/order/order.types'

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

/** 订单状态机允许的步骤外动作：发货经 ship 端点，退款由支付退款审批驱动 */
export const ORDER_ACTIONS: Readonly<Record<OrderStatus, Array<{ status: OrderStatus; label: string }>>> = {
    1: [
        { status: 2, label: '确认支付' },
        { status: 7, label: '取消订单' },
    ],
    2: [],
    3: [{ status: 4, label: '完成' }],
    4: [],
    5: [],
    6: [],
    7: [],
}

/** 订单来源字典 */
export type OrderChannel = OrderExportItem['channel']

/** 订单来源中文标签 */
export const ORDER_CHANNEL_LABELS: Readonly<Record<OrderChannel, string>> = {
    POS: '门店',
    DELIVERY: '外卖',
    MALL: '商城',
}

const CSV_HEADERS = [
    '订单号',
    '来源',
    '状态',
    '商品金额(元)',
    '运费(元)',
    '订单总额(元)',
    '实付金额(元)',
    '场景ID',
    '代理商ID',
    '创建时间',
    '支付时间',
]

const escapeCsvCell = (value: string): string =>
    /[",\r\n]/u.test(value) ? `"${value.replace(/"/gu, '""')}"` : value

/** 把导出摘要行转换为带表头的 CSV 文本（字段为脱敏白名单，不含收货信息） */
export function buildOrdersCsv(rows: readonly OrderExportItem[]): string {
    const lines = rows.map((row) =>
        [
            row.orderNo,
            ORDER_CHANNEL_LABELS[row.channel],
            ORDER_STATUS_LABELS[row.status],
            formatCentsToYuan(row.goodsAmountCents),
            formatCentsToYuan(row.freightFeeCents),
            formatCentsToYuan(row.totalAmountCents),
            formatCentsToYuan(row.paidAmountCents),
            row.sceneId === null ? '' : String(row.sceneId),
            row.agentId === null ? '' : String(row.agentId),
            row.createdAt,
            row.paidAt ?? '',
        ]
            .map(escapeCsvCell)
            .join(','),
    )
    return [CSV_HEADERS.join(','), ...lines].join('\n')
}
