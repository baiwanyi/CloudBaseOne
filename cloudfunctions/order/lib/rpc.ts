/**
 * 订单履约 RPC 端口：把 订单履约域的 PostgREST 函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB 调用 public 下 SECURITY DEFINER 函数，与 product 同构；写入错误转 OrderRequestError。
 * 关键约束：全部调用参数化传参、不拼接 SQL；RDB 显式使用 GATEWAY 接入模式；写函数返回 {ok,data|code,message} 并在此统一解包。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import type { OrderStatus } from '@packages/shared-types/order'
import { OrderRequestError } from './response'
import type {
    OrderCreateInput,
    OrderCreateResult,
    OrderDetail,
    OrderExportInput,
    OrderExportResult,
    OrderListInput,
    OrderListResult,
    OrderShipResult,
    PublicOrderStatus,
} from '../../../modules/order/order.contracts'
import type { OrderFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    NOT_FOUND: 404,
    CONFLICT: 409,
    VALIDATION: 400,
}

/** 解包 RPC 写结果：ok 为真返回 data，否则抛业务错误 */
function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') throw new Error('RPC 写入返回结构异常')
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        throw new OrderRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    return value.data as TData
}

/** RPC 调用端口：生产由 CloudBase SDK 实现，测试注入内存实现 */
export interface OrderRpc {
    orderCreate(tenantId: number, payload: OrderCreateInput): Promise<OrderCreateResult>
    orderList(tenantId: number, query: OrderListInput): Promise<OrderListResult>
    orderGet(tenantId: number, orderId: number): Promise<OrderDetail | null>
    orderTransition(
        tenantId: number,
        orderId: number,
        status: OrderStatus,
        remark: string | null,
    ): Promise<{ id: number; status: OrderStatus }>
    orderShip(tenantId: number, orderId: number): Promise<OrderShipResult>
    orderExport(tenantId: number, query: OrderExportInput, operator: string): Promise<OrderExportResult>
    publicStatus(tenantId: number, orderNo: string): Promise<PublicOrderStatus | null>
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCloudBaseRpc(config: OrderFunctionConfig): OrderRpc {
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
    const read = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> => {
        const value = await call(fn, args)
        if (value === null || value === undefined) throw new Error(`RPC ${fn} 返回空结果`)
        return value as TData
    }
    const readNullable = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData | null> => {
        const value = await call(fn, args)
        return (value === null || value === undefined ? null : value) as TData | null
    }
    const write = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> =>
        expectWrite<TData>(await call(fn, args))

    return {
        publicStatus: (tenantId, orderNo) =>
            readNullable('order_public_status', { p_tenant_id: tenantId, p_order_no: orderNo }),
        orderCreate: (tenantId, payload) => write('order_create', { p_tenant_id: tenantId, p_payload: payload }),
        orderList: (tenantId, query) => read('order_list', { p_tenant_id: tenantId, p_query: query }),
        orderGet: (tenantId, orderId) => readNullable('order_get', { p_tenant_id: tenantId, p_order_id: orderId }),
        orderTransition: (tenantId, orderId, status, remark) =>
            write('order_transition', {
                p_tenant_id: tenantId,
                p_order_id: orderId,
                p_status: status,
                p_remark: remark,
            }),
        orderShip: (tenantId, orderId) => write('order_ship', { p_tenant_id: tenantId, p_order_id: orderId }),
        orderExport: (tenantId, query, operator) =>
            write('order_export', { p_tenant_id: tenantId, p_query: query, p_operator: operator }),
    }
}
