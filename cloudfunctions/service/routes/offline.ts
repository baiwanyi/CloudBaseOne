/**
 * 离线补录路由：小程序终端提交 client_event_id 幂等草稿并查询补录队列。
 * 复用约定：入参经 zod 校验，经 CloudBaseApp RdbService 以 GATEWAY 模式调用 PG 函数；
 * 读用 notify:read、写用 notify:update。
 * 关键约束：client_event_id 幂等，载荷经服务端校验，会话身份由守卫注入。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { z } from 'zod'
import { handleRoute, readGuards, writeGuards, type ServiceRoute } from './shared'
import type { ServiceFunctionConfig } from '../lib/config'
import { ServiceRequestError, okResult, type ServicePayload } from '../lib/response'
import { requireTenant } from '../middleware'
import { OfflineEndpoint } from '../terminal.contracts'

export interface OfflineRpc {
    submit(tenantId: number, payload: Record<string, unknown>): Promise<unknown>
    list(tenantId: number, limit: number): Promise<unknown>
    resolve(tenantId: number, payload: Record<string, unknown>): Promise<unknown>
    syncPush(tenantId: number, payload: Record<string, unknown>): Promise<unknown>
    syncStatus(tenantId: number, status: number | null): Promise<unknown>
    displayState(tenantId: number, input: { storeId: number; state: Record<string, unknown> }): Promise<unknown>
    approveDual(
        tenantId: number,
        input: { id: number; storeManagerUid: string; financeUid: string },
    ): Promise<unknown>
    takeoutReconcile(tenantId: number, date: string): Promise<unknown>
}

const WRITE_STATUS: Readonly<Record<string, number>> = {
    VALIDATION: 400,
    NOT_FOUND: 404,
    CONFLICT: 409,
}

/** 将落库后的外向屏状态转发到常驻服务，由单一 WebSocket 入口广播 */
async function forwardDisplayState(
    config: ServiceFunctionConfig,
    tenantId: number,
    input: { storeId: number; state: Record<string, unknown> },
): Promise<void> {
    const host = config.displayWsHost
    const key = config.displayInternalKey
    if (host === null || key === null || key.length < 32) return
    const inner = input.state['state']
    const status = inner === 'IDLE' ? 'IDLE' : inner === 'QR_READY' ? 'PAYING' : inner === 'PAID' ? 'IDLE' : null
    if (status === null) return
    const body: Record<string, unknown> = {
        tenantId,
        storeId: input.storeId,
        status,
        amountCents: input.state['amountCents'] ?? 0,
        orderNo: input.state['orderNo'] ?? null,
        qrUrl: input.state['qrUrl'] ?? null,
    }
    try {
        const response = await fetch(`${host.replace(/\/+$/u, '')}/state`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', Authorization: `Bearer ${key}` },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(5000),
        })
        if (!response.ok) {
            console.info(JSON.stringify({ '[service][外向屏转发失败]': 'status', status: response.status }))
        }
    } catch (error) {
        console.info(JSON.stringify({
            '[service][外向屏转发失败]': error instanceof Error ? error.message : 'unknown',
        }))
    }
}

/** 构造离线补录 PG RPC 实现 */
export function createOfflineRpc(config: ServiceFunctionConfig): OfflineRpc {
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
            throw new Error(response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`)
        }
        return response.data
    }
    const write = async (fn: string, args: Record<string, unknown>, fallbackMessage: string): Promise<unknown> => {
        const value = await call(fn, args)
        if (typeof value !== 'object' || value === null || !('ok' in value)) {
            throw new Error(`RPC ${fn} 返回结构异常`)
        }
        const record = value as { ok: boolean; code?: string; message?: string; data?: unknown }
        if (!record.ok) {
            const code = record.code ?? 'VALIDATION'
            throw new ServiceRequestError(WRITE_STATUS[code] ?? 400, code, record.message ?? fallbackMessage)
        }
        return record.data
    }
    return {
        submit: (tenantId, payload) => write('offline_draft_submit', { p_tenant_id: tenantId, p_payload: payload }, '补录提交失败'),
        resolve: (tenantId, payload) => write('offline_draft_resolve', { p_tenant_id: tenantId, p_payload: payload }, '补录审批失败'),
        syncPush: (tenantId, payload) => write('sync_event_push', { p_tenant_id: tenantId, p_payload: payload }, '同步事件提交失败'),
        syncStatus: (tenantId, status) => call('sync_event_status', { p_tenant_id: tenantId, p_status: status }),
        displayState: async (tenantId, input) => {
            const result = await write('display_bind_state', {
                p_tenant_id: tenantId,
                p_payload: input,
            }, '外向屏状态推送失败')
            await forwardDisplayState(config, tenantId, input)
            return result
        },
        approveDual: (tenantId, input) => write('offline_draft_approve', {
            p_tenant_id: tenantId,
            p_payload: input,
        }, '离线草稿双人复核失败'),
        list: async (tenantId, limit) => call('offline_draft_list', { p_tenant_id: tenantId, p_limit: limit }),
        takeoutReconcile: async (tenantId, date) => {
            const value = await call('takeout_reconcile', { p_tenant_id: tenantId, p_date: date })
            if (typeof value !== 'object' || value === null || !('ok' in value)) {
                throw new Error('RPC takeout_reconcile 返回结构异常')
            }
            const record = value as { ok: boolean; message?: string; data?: unknown }
            if (!record.ok) throw new ServiceRequestError(400, 'VALIDATION', record.message ?? '外卖对账失败')
            return record.data
        },
    }
}

const submitSchema = z.object({
    clientEventId: z.string().trim().min(1).max(128),
    payload: z.record(z.string(), z.unknown()).default({}),
})
const listSchema = z.object({ limit: z.number().int().min(1).max(100).default(50) })
const reconcileSchema = z.object({ date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/u).optional() })

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    throw new ServiceRequestError(400, 'PARAMS_INVALID', '离线补录参数不合法')
}

export function createOfflineRoutes(rpc: OfflineRpc): readonly ServiceRoute[] {
    return [
        {
            method: 'POST',
            path: '/business/offline/submit',
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, OfflineEndpoint.SUBMIT, async () => {
                    const input = parseBody(submitSchema, ctx.request)
                    const data = await rpc.submit(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, OfflineEndpoint.SUBMIT)
                }),
        },
        {
            method: 'POST',
            path: '/business/offline/list',
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, OfflineEndpoint.LIST, async () => {
                    const { limit } = parseBody(listSchema, ctx.request)
                    const data = await rpc.list(requireTenant(ctx.scope), limit)
                    return okResult(ctx.scope, data, OfflineEndpoint.LIST)
                }),
        },
        {
            method: 'POST',
            path: '/admin/takeout/reconcile',
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, OfflineEndpoint.TAKEOUT_RECONCILE, async () => {
                    const { date } = parseBody(reconcileSchema, ctx.request)
                    const data = await rpc.takeoutReconcile(requireTenant(ctx.scope), date ?? '')
                    return okResult(ctx.scope, data, OfflineEndpoint.TAKEOUT_RECONCILE)
                }),
        },
    ]
}
