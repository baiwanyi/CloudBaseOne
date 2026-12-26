/**
 * 终端打印契约：声明设备与模板管理、任务生成/拉取/回执/补打及商城订单打印数据端点。
 * 复用约定：本模块只含类型与常量，端点路径含 /terminal 网关前缀；由 cloudfunctions/terminal 与 Web 端共用。
 * 关键约束：TCP 9100 小票与 BLE 杯贴按设备协议分发，补打审计留痕，内容快照不含凭据。
 */

/** 终端打印端点 */
export const TerminalEndpoint = {
    INTERNAL_PRINT_CREATE_TASK: '/terminal/internal/print/create-task',
    INTERNAL_PRINT_PENDING: '/terminal/internal/print/pending',
    INTERNAL_PRINT_REPORT: '/terminal/internal/print/report',
    ADMIN_PRINTER_LIST: '/terminal/admin/printer/list',
    ADMIN_PRINTER_UPSERT: '/terminal/admin/printer/upsert',
    ADMIN_TEMPLATES_LIST: '/terminal/admin/print-templates/list',
    ADMIN_TEMPLATES_UPSERT: '/terminal/admin/print-templates/upsert',
    ADMIN_PRINT_REPRINT: '/terminal/admin/print/reprint',
    ADMIN_MALL_ORDER_DATA: '/terminal/admin/print/mall-order-data',
    BUSINESS_PRINT_PENDING: '/terminal/business/print/pending',
    BUSINESS_PRINT_REPORT: '/terminal/business/print/report',
} as const

/** 离线补录端点（小程序终端与服务端队列） */
export const OfflineEndpoint = {
    SUBMIT: '/service/business/offline/submit',
    LIST: '/service/business/offline/list',
    TAKEOUT_RECONCILE: '/service/admin/takeout/reconcile',
} as const

/** 打印类型 */
export type PrintType = 'RECEIPT' | 'CUP_LABEL' | 'MALL_ORDER'

/** 打印设备协议 */
export type PrinterProtocol = 'TCP_9100' | 'BLE'

/** 打印设备项（不含设备密钥） */
export interface PrinterConfigItem {
    id: number
    storeId: number
    name: string
    protocol: PrinterProtocol
    status: 0 | 1
}

/** 打印模板项 */
export interface PrintTemplateItem {
    id: number
    code: string
    name: string
    printType: PrintType
    version: number
    content: string
    status: 0 | 1
}

/** 待打任务（供小程序终端拉取） */
export interface PendingPrintTask {
    id: number
    orderId: number
    printType: PrintType
    contentSnapshot: Record<string, unknown>
    protocol: PrinterProtocol | null
    deviceKey: string | null
    retryCount: number
}
