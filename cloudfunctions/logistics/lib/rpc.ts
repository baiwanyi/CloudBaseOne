/**
 * 物流 RPC 端口：把物流域 PostgREST 函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB 调用 public 下 SECURITY DEFINER 函数，写入错误转 LogisticsRequestError。
 * 关键约束：全部调用参数化传参；写函数返回 {ok,data|code,message} 统一解包；凭证密文只在服务端流转。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { LogisticsRequestError } from './response'
import type {
    DeliveryCreateInput,
    DeliveryCreateResult,
    DeliveryDetail,
    DeliveryListInput,
    DeliveryListResult,
    DeliveryStatus,
    DeliveryTransitionResult,
    LogisticsAccountItem,
    LogisticsAccountUpsertResult,
    PrintRecordCreateResult,
    PrintRecordListInput,
    PrintRecordListResult,
} from '../../../modules/logistics/logistics.contracts'
import type { LogisticsFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    NOT_FOUND: 404,
    ORDER_NOT_FOUND: 404,
    CONFLICT: 409,
    DUPLICATE_WAYBILL: 409,
    DUPLICATE_FLASH_ORDER: 409,
}

function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') throw new Error('RPC 写入返回结构异常')
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        throw new LogisticsRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    return value.data as TData
}

export interface LogisticsCallbackApplyInput {
    readonly waybillNo: string | null
    readonly flashOrderNo: string | null
    readonly eventId: string
    readonly status: DeliveryStatus | ''
    readonly tracking: Record<string, unknown> | null
    readonly rawHash: string
}

export interface LogisticsCallbackApplyResult {
    readonly ignored: boolean
    readonly isIdempotent: boolean
    readonly reason: string | null
    readonly deliveryId: number | null
    readonly tenantId: number | null
    readonly status: string | null
}

export interface LogisticsRpc {
    accountList(tenantId: number, provider: string | null): Promise<{ items: LogisticsAccountItem[] }>
    accountUpsert(
        tenantId: number,
        payload: {
            provider: string
            courierCode: string
            accountNo: string
            encryptedCredential: string
            status?: 0 | 1
        },
    ): Promise<LogisticsAccountUpsertResult>
    accountUnbind(tenantId: number, id: number): Promise<{ id: number; status: 0 }>
    deliveryList(tenantId: number, query: DeliveryListInput): Promise<DeliveryListResult>
    deliveryGet(tenantId: number, id: number): Promise<DeliveryDetail | null>
    customerDelivery(
        tenantId: number,
        customerId: number,
        orderNo: string,
    ): Promise<Record<string, unknown> | null>
    deliveryCreate(tenantId: number, input: DeliveryCreateInput): Promise<DeliveryCreateResult>
    deliveryTransition(
        tenantId: number,
        id: number,
        status: DeliveryStatus,
        tracking: Record<string, unknown> | null,
    ): Promise<DeliveryTransitionResult>
    printRecordCreate(
        tenantId: number,
        payload: {
            waybillNo: string
            printSize: string
            printTemplate: string
            operatorId: string | null
            batchId?: string | null
            status?: string
        },
    ): Promise<PrintRecordCreateResult>
    printRecordList(tenantId: number, query: PrintRecordListInput): Promise<PrintRecordListResult>
    callbackApply(input: LogisticsCallbackApplyInput): Promise<LogisticsCallbackApplyResult>
}

export function createCloudBaseRpc(config: LogisticsFunctionConfig): LogisticsRpc {
    let cachedRdb: RdbService | null = null
    const getRdb = (): RdbService => {
        if (cachedRdb === null) {
            const app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                accessKey: config.apiKey,
                endPointMode: 'GATEWAY',
            })
            cachedRdb = new RdbService(app)
        }
        return cachedRdb
    }
    const call = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
        const response = await getRdb().rpc<unknown>(fn, args)
        if (response.error !== null) {
            const message = response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`
            throw new Error(message)
        }
        return response.data
    }
    const read = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
        const value = await call(fn, args)
        if (value === null || value === undefined) throw new Error(`RPC ${fn} 返回空结果`)
        return value as T
    }
    const readNullable = async <T>(fn: string, args: Record<string, unknown>): Promise<T | null> => {
        const value = await call(fn, args)
        return (value === null || value === undefined ? null : value) as T | null
    }
    const write = async <T>(fn: string, args: Record<string, unknown>): Promise<T> =>
        expectWrite<T>(await call(fn, args))
    return {
        accountList: (tenantId, provider) =>
            read('logistics_account_list', { p_tenant_id: tenantId, p_provider: provider }),
        accountUpsert: (tenantId, payload) =>
            write('logistics_account_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        accountUnbind: (tenantId, id) => write('logistics_account_unbind', { p_tenant_id: tenantId, p_id: id }),
        deliveryList: (tenantId, query) =>
            read('logistics_delivery_list', { p_tenant_id: tenantId, p_query: query }),
        customerDelivery: (tenantId, customerId, orderNo) =>
            readNullable('mall_customer_logistics', {
                p_tenant_id: tenantId,
                p_customer_id: customerId,
                p_order_no: orderNo,
            }),
        deliveryGet: (tenantId, id) =>
            readNullable('logistics_delivery_get', { p_tenant_id: tenantId, p_delivery_id: id }),
        deliveryCreate: (tenantId, input) =>
            write('logistics_delivery_create', { p_tenant_id: tenantId, p_payload: input }),
        deliveryTransition: (tenantId, id, status, tracking) =>
            write('logistics_delivery_transition', {
                p_tenant_id: tenantId,
                p_delivery_id: id,
                p_status: status,
                p_tracking: tracking,
            }),
        printRecordCreate: (tenantId, payload) =>
            write('logistics_print_record_create', { p_tenant_id: tenantId, p_payload: payload }),
        printRecordList: (tenantId, query) =>
            read('logistics_print_records', { p_tenant_id: tenantId, p_query: query }),
        callbackApply: async (input) => {
            const value = await call('logistics_callback_apply', {
                p_waybill_no: input.waybillNo,
                p_flash_order_no: input.flashOrderNo,
                p_event_id: input.eventId,
                p_status: input.status,
                p_tracking: input.tracking,
                p_raw_hash: input.rawHash,
            })
            if (!isRecord(value) || typeof value['ok'] !== 'boolean') throw new Error('RPC 回调结果结构异常')
            if (!value['ok']) {
                const code = typeof value['code'] === 'string' && value['code'].length > 0 ? value['code'] : 'VALIDATION'
                const message =
                    typeof value['message'] === 'string' && value['message'].length > 0 ? value['message'] : '回调处理失败'
                throw new LogisticsRequestError(WRITE_STATUS[code] ?? 400, code, message)
            }
            return {
                ignored: value['ignored'] === true,
                isIdempotent: value['isIdempotent'] === true,
                reason: typeof value['reason'] === 'string' ? value['reason'] : null,
                deliveryId: typeof value['deliveryId'] === 'number' ? value['deliveryId'] : null,
                tenantId: typeof value['tenantId'] === 'number' ? value['tenantId'] : null,
                status: typeof value['status'] === 'string' ? value['status'] : null,
            }
        },
    }
}
