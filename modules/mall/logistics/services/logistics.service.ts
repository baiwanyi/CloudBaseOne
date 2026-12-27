/**
 * 物流模块服务层：封装物流账号、运单与打印记录的会话鉴权调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /logistics 端点，响应已由 V4 包络解包。
 * 关键约束：凭证由服务端加密存储，前端不持有解密能力；请求不携带 tenantId。
 */
import { requestWithTenant } from '@apps/utils'
import type {
    DeliveryCreateInput,
    DeliveryCreateResult,
    DeliveryDetail,
    DeliveryListInput,
    DeliveryListResult,
    DeliveryTransitionInput,
    DeliveryTransitionResult,
    LogisticsAccountItem,
    LogisticsAccountUpsertInput,
    LogisticsAccountUpsertResult,
    PrintRecordCreateResult,
    PrintRecordListInput,
    PrintRecordListResult,
} from '../../../../cloudfunctions/logistics/logistics.contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/logistics', path, Object.fromEntries(Object.entries(body)))
}

export const logisticsService = {
    listAccounts: (input: { provider?: string } = {}): Promise<{ items: LogisticsAccountItem[] }> =>
        call('/accounts/list', input),
    upsertAccount: (input: LogisticsAccountUpsertInput): Promise<LogisticsAccountUpsertResult> =>
        call('/accounts/upsert', input),
    unbindAccount: (id: number): Promise<{ id: number; status: 0 }> => call('/accounts/unbind', { id }),
    listDeliveries: (input: DeliveryListInput): Promise<DeliveryListResult> => call('/deliveries/list', input),
    getDelivery: async (id: number): Promise<DeliveryDetail> => {
        const result = await call<{ item: DeliveryDetail }>('/deliveries/get', { id })
        return result.item
    },
    createDelivery: (input: DeliveryCreateInput): Promise<DeliveryCreateResult> => call('/deliveries/create', input),
    transitionDelivery: (input: DeliveryTransitionInput): Promise<DeliveryTransitionResult> =>
        call('/deliveries/transition', input),
    listPrintRecords: (input: PrintRecordListInput): Promise<PrintRecordListResult> =>
        call('/print/records/list', input),
    createPrintRecord: (input: {
        waybillNo: string
        printSize: string
        printTemplate?: string
        batchId?: string | null
    }): Promise<PrintRecordCreateResult> => call('/print/records/create', input),
}
