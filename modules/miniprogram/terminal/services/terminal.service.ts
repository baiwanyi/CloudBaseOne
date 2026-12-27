/**
 * 终端打印服务端点：封装设备/模板管理与任务补打。
 * 复用约定：经 @apps/utils 的 requestWithTenant 访问 /terminal 管理端点，响应已由 V4 包络解包。
 * 关键约束：内部任务生成/拉取/回执端点仅供小程序终端调用，不暴露到前端服务层。
 */
import { requestWithTenant } from '@apps/utils'
import type { PrinterConfigItem, PrintTemplateItem } from '../../../../cloudfunctions/terminal/terminal.contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/terminal', path, Object.fromEntries(Object.entries(body)))
}

export const terminalService = {
    printers: (): Promise<{ items: PrinterConfigItem[] }> => call('/admin/printer/list'),
    upsertPrinter: (input: {
        storeId: number
        name: string
        protocol: 'TCP_9100' | 'BLE'
        deviceKey?: string
    }): Promise<unknown> => call('/admin/printer/upsert', input),
    templates: (): Promise<{ items: PrintTemplateItem[] }> => call('/admin/print-templates/list'),
    upsertTemplate: (input: {
        code: string
        name: string
        printType: 'RECEIPT' | 'CUP_LABEL' | 'MALL_ORDER'
        content: string
    }): Promise<unknown> => call('/admin/print-templates/upsert', input),
    reprint: (taskId: number): Promise<unknown> => call('/admin/print/reprint', { taskId }),
    mallOrderData: (input: { orderId: number; storeId?: number | null }): Promise<unknown> =>
        call('/admin/print/mall-order-data', { ...input, printType: 'MALL_ORDER' }),
}
