/**
 * 物流路由：物流账号绑定/解绑/列表、运单创建/查询/流转与面单打印记录。
 * 复用约定：入参经 zod 校验，读用 logistics:read、写用 logistics:update；账号凭证在此加密后入 RPC。
 * 关键约束：凭证明文不进入响应与日志；运单状态机与面单尺寸由服务端校验；租户由会话推导。
 */
import {
    accountListSchema,
    accountUnbindSchema,
    accountUpsertSchema,
    deliveryCreateSchema,
    deliveryGetSchema,
    deliveryListSchema,
    deliveryTransitionSchema,
    parseBody,
    printRecordCreateSchema,
    printRecordListSchema,
} from './fields'
import { handleRoute, LOGISTICS_PATHS, readGuards, writeGuards, type LogisticsRoute } from './shared'
import type { LogisticsRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { LogisticsEndpoint } from '../../../modules/logistics/logistics.contracts'
import { getConfig } from '../lib/config'
import { encryptCredential } from '../lib/credential'
import { LogisticsRequestError, okResult, type LogisticsPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createLogisticsRoutes(rpc: LogisticsRpc): readonly LogisticsRoute[] {
    return [
        {
            method: 'POST',
            path: LOGISTICS_PATHS.accountsList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<LogisticsPayload>> =>
                handleRoute(ctx.scope, LogisticsEndpoint.ACCOUNTS_LIST, async () => {
                    const input = parseBody(accountListSchema, ctx.request)
                    const data = await rpc.accountList(requireTenant(ctx.scope), input.provider ?? null)
                    return okResult(ctx.scope, data, LogisticsEndpoint.ACCOUNTS_LIST)
                }),
        },
        {
            method: 'POST',
            path: LOGISTICS_PATHS.accountsUpsert,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<LogisticsPayload>> =>
                handleRoute(ctx.scope, LogisticsEndpoint.ACCOUNTS_UPSERT, async () => {
                    const input = parseBody(accountUpsertSchema, ctx.request)
                    const encryptedCredential = encryptCredential(getConfig().apiKey, input.credential)
                    const data = await rpc.accountUpsert(requireTenant(ctx.scope), {
                        provider: input.provider,
                        courierCode: input.courierCode ?? '',
                        accountNo: input.accountNo,
                        encryptedCredential,
                        ...(input.status === undefined ? {} : { status: input.status }),
                    })
                    return okResult(ctx.scope, data, LogisticsEndpoint.ACCOUNTS_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: LOGISTICS_PATHS.accountsUnbind,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<LogisticsPayload>> =>
                handleRoute(ctx.scope, LogisticsEndpoint.ACCOUNTS_UNBIND, async () => {
                    const { id } = parseBody(accountUnbindSchema, ctx.request)
                    const data = await rpc.accountUnbind(requireTenant(ctx.scope), id)
                    return okResult(ctx.scope, data, LogisticsEndpoint.ACCOUNTS_UNBIND)
                }),
        },
        {
            method: 'POST',
            path: LOGISTICS_PATHS.deliveriesList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<LogisticsPayload>> =>
                handleRoute(ctx.scope, LogisticsEndpoint.DELIVERIES_LIST, async () => {
                    const input = parseBody(deliveryListSchema, ctx.request)
                    const data = await rpc.deliveryList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, LogisticsEndpoint.DELIVERIES_LIST)
                }),
        },
        {
            method: 'POST',
            path: LOGISTICS_PATHS.deliveryGet,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<LogisticsPayload>> =>
                handleRoute(ctx.scope, LogisticsEndpoint.DELIVERY_GET, async () => {
                    const { id } = parseBody(deliveryGetSchema, ctx.request)
                    const item = await rpc.deliveryGet(requireTenant(ctx.scope), id)
                    if (item === null) throw new LogisticsRequestError(404, 'NOT_FOUND', '运单不存在')
                    return okResult(ctx.scope, { item }, LogisticsEndpoint.DELIVERY_GET)
                }),
        },
        {
            method: 'POST',
            path: LOGISTICS_PATHS.deliveryCreate,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<LogisticsPayload>> =>
                handleRoute(ctx.scope, LogisticsEndpoint.DELIVERY_CREATE, async () => {
                    const input = parseBody(deliveryCreateSchema, ctx.request)
                    const data = await rpc.deliveryCreate(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, LogisticsEndpoint.DELIVERY_CREATE)
                }),
        },
        {
            method: 'POST',
            path: LOGISTICS_PATHS.deliveryTransition,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<LogisticsPayload>> =>
                handleRoute(ctx.scope, LogisticsEndpoint.DELIVERY_TRANSITION, async () => {
                    const input = parseBody(deliveryTransitionSchema, ctx.request)
                    const data = await rpc.deliveryTransition(
                        requireTenant(ctx.scope),
                        input.id,
                        input.status,
                        input.tracking ?? null,
                    )
                    return okResult(ctx.scope, data, LogisticsEndpoint.DELIVERY_TRANSITION)
                }),
        },
        {
            method: 'POST',
            path: LOGISTICS_PATHS.printRecordsList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<LogisticsPayload>> =>
                handleRoute(ctx.scope, LogisticsEndpoint.PRINT_RECORDS_LIST, async () => {
                    const input = parseBody(printRecordListSchema, ctx.request)
                    const data = await rpc.printRecordList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, LogisticsEndpoint.PRINT_RECORDS_LIST)
                }),
        },
        {
            method: 'POST',
            path: LOGISTICS_PATHS.printRecordCreate,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<LogisticsPayload>> =>
                handleRoute(ctx.scope, LogisticsEndpoint.PRINT_RECORD_CREATE, async () => {
                    const input = parseBody(printRecordCreateSchema, ctx.request)
                    const data = await rpc.printRecordCreate(requireTenant(ctx.scope), {
                        waybillNo: input.waybillNo,
                        printSize: input.printSize,
                        printTemplate: input.printTemplate ?? '',
                        operatorId: ctx.scope.uid ?? 'unknown',
                        ...(input.batchId === undefined ? {} : { batchId: input.batchId }),
                        ...(input.status === undefined ? {} : { status: input.status }),
                    })
                    return okResult(ctx.scope, data, LogisticsEndpoint.PRINT_RECORD_CREATE)
                }),
        },
    ]
}
