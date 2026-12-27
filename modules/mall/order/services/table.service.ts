/**
 * 桌台点单服务端点：封装桌台维护、开台、加菜、合单、清台与预约。
 * 复用约定：经 @apps/utils 的 requestWithTenant 访问 /order/tables 端点，响应已由 V4 包络解包。
 * 关键约束：订单与库存归因由服务端处理，前端仅提交菜单与桌台意图。
 */
import { requestWithTenant } from '@apps/utils'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/order', path, Object.fromEntries(Object.entries(body)))
}

export interface StoreTableItem {
    id: number
    code: string
    name: string
    seats: number
    status: 0 | 1 | 2
    mainOrderId: number | null
}

export const tableService = {
    list: (storeId?: number | null): Promise<{ items: StoreTableItem[] }> =>
        call('/tables/list', { ...(storeId === undefined || storeId === null ? {} : { storeId }) }),
    open: (input: { tableId: number; orderNo: string; reserveSlot?: string | null }): Promise<{ orderId: number }> =>
        call('/tables/open', input),
    addItems: (input: { orderId: number; items: Array<{ skuId: number; quantity: number }> }): Promise<unknown> =>
        call('/tables/add-items', input),
    merge: (input: { mainOrderId: number; childOrderId: number }): Promise<unknown> =>
        call('/tables/merge', input),
    clear: (tableId: number): Promise<unknown> => call('/tables/clear', { tableId }),
    reserve: (input: { tableId: number; reserveAt: string }): Promise<unknown> => call('/tables/reservation', input),
}
