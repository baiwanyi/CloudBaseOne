/**
 * 小程序经营看板、租户积分与外卖对账只读路由：按 dashboard:read 会话守卫聚合现有 PG 白名单函数。
 * 复用约定：复用 @packages/fn 的 createTerminalOrSessionGuard 与 createTenantRpcCaller，不新增业务表。
 * 关键约束：全部按服务端 tenant_id 过滤；只返回只读聚合结果，不含成本明细与顾客个人信息。
 */
import { parseJsonObject, type DispatchResult, type HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import {
    createTerminalOrSessionGuard,
    type RpcCaller,
} from '@packages/fn'
import { PermissionCode } from '@packages/contracts'
import { handleRoute, type ServiceRoute } from './shared'
import { ServiceRequestError, okResult, type ServicePayload } from '../lib/response'
import {
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    type ServiceScope,
} from '../middleware'
import { readEnvString } from '@packages/fn'

const emptySchema = z.object({})
const reconcileSchema = z.object({ date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/u).optional() })

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    rawBody: string,
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new ServiceRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}

export function createMiniViewRoutes(callRpc: RpcCaller): readonly ServiceRoute[] {
    const guards: readonly HttpGuard<ServiceScope>[] = [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('read'),
        createTerminalOrSessionGuard(
            readEnvString('TERMINAL_SESSION_KEY'),
            PermissionCode.DASHBOARD_READ,
            createSessionGuard(PermissionCode.DASHBOARD_READ),
        ),
        createTenantGuard(),
    ]
    return [
        {
            method: 'POST',
            path: '/public/mini/dashboard',
            guards,
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'public.mini.dashboard', async () => {
                    parseBody(emptySchema, ctx.request.rawBody)
                    const tenantId = ctx.scope.tenantId
                    if (tenantId === null) throw new ServiceRequestError(401, 'TENANT_MISSING', '缺少租户上下文')
                    const [dailyStats, forecasts, alerts] = await Promise.all([
                        callRpc('daily_stats_list', { p_tenant_id: tenantId, p_limit: 30 }),
                        callRpc('forecast_snapshot_list', { p_tenant_id: tenantId, p_limit: 7 }),
                        callRpc('analysis_alert_list', { p_tenant_id: tenantId, p_query: { limit: 10 } }),
                    ])
                    return okResult(ctx.scope, { dailyStats, forecasts, alerts }, 'public.mini.dashboard')
                }),
        },
        {
            method: 'POST',
            path: '/public/mini/credit',
            guards,
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'public.mini.credit', async () => {
                    parseBody(emptySchema, ctx.request.rawBody)
                    const tenantId = ctx.scope.tenantId
                    if (tenantId === null) throw new ServiceRequestError(401, 'TENANT_MISSING', '缺少租户上下文')
                    const [balance, campaigns, ledger] = await Promise.all([
                        callRpc('credit_balance_get', { p_tenant_id: tenantId }),
                        callRpc('credit_campaign_list', { p_tenant_id: tenantId }),
                        callRpc('credit_ledger_list', { p_tenant_id: tenantId, p_query: { limit: 20 } }),
                    ])
                    return okResult(ctx.scope, { balance, campaigns, ledger }, 'public.mini.credit')
                }),
        },
        {
            method: 'POST',
            path: '/public/mini/takeout/reconcile',
            guards,
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'public.mini.takeout.reconcile', async () => {
                    const { date } = parseBody(reconcileSchema, ctx.request.rawBody)
                    const tenantId = ctx.scope.tenantId
                    if (tenantId === null) throw new ServiceRequestError(401, 'TENANT_MISSING', '缺少租户上下文')
                    const data = await callRpc('takeout_reconcile', { p_tenant_id: tenantId, p_date: date ?? '' })
                    return okResult(ctx.scope, data, 'public.mini.takeout.reconcile')
                }),
        },
    ]
}
