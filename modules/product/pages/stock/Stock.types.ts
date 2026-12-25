/**
 * 库存页面类型：定义库存查询入参、操作弹窗表单与展示常量。
 * 复用约定：类型与契约字段对齐，常量供流水类型与低库存预警共享。
 * 关键约束：查询入参二选一由组合器解析，表单不持有 SKU 标识。
 */

/** 库存查询入参：skuId 与 code 至少提供一个 */
export interface StockLookupInput {
    skuId?: number
    code?: string
}

/** 库存操作模式：in=入库 adjust=手动调整 */
export type StockOpMode = 'in' | 'adjust'

/** 库存操作弹窗表单 */
export interface StockOpFormData {
    mode: StockOpMode
    quantity: number
    remark: string
}

/** 库存操作表单默认值 */
export const INITIAL_STOCK_OP_FORM: StockOpFormData = {
    mode: 'in',
    quantity: 1,
    remark: '',
}

/** 低库存预警阈值 */
export const LOW_STOCK_THRESHOLD = 10

/** 流水类型中文标签 */
export const STOCK_TYPE_LABELS: Readonly<Record<number, string>> = {
    1: '入库',
    2: '出库',
    3: '退款回仓',
    4: '手动调整',
}

/** 流水类型徽标变体 */
export const STOCK_TYPE_VARIANTS: Readonly<Record<number, 'default' | 'secondary' | 'destructive' | 'outline'>> = {
    1: 'default',
    2: 'destructive',
    3: 'secondary',
    4: 'outline',
}
