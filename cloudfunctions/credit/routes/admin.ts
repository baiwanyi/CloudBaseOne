/**
 * 积分管理路由：余额查询、策略读取/保存、功能单价目录与加量包目录查询。
 * 复用约定：入参经 zod 校验，读用 credit:read、写用 credit:manage；操作人与租户由会话身份推导。
 * 关键约束：余额与策略返回白名单 DTO；策略保存仅覆盖提供字段，不接收租户参数。
 */
import { parseBody, policyUpsertSchema } from './fields'
import { adminReadGuards, adminWriteGuards, CREDIT_PATHS, handleRoute, type CreditRoute } from './shared'
import type { CreditRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { CreditEndpoint } from '../../../modules/credit/credit.contracts'
import { okResult, type CreditPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createAdminRoutes(rpc: CreditRpc): readonly CreditRoute[] {
    return [
        {
            method: 'POST',
            path: CREDIT_PATHS.adminBalance,
            guards: adminReadGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.ADMIN_BALANCE, async () => {
                    const data = await rpc.balanceGet(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, CreditEndpoint.ADMIN_BALANCE)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.adminPolicyGet,
            guards: adminReadGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.ADMIN_POLICY_GET, async () => {
                    const data = await rpc.policyGet(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, CreditEndpoint.ADMIN_POLICY_GET)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.adminPolicyUpsert,
            guards: adminWriteGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.ADMIN_POLICY_UPSERT, async () => {
                    const input = parseBody(policyUpsertSchema, ctx.request)
                    const data = await rpc.policyUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CreditEndpoint.ADMIN_POLICY_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.adminPriceCatalogList,
            guards: adminReadGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.ADMIN_PRICE_CATALOG_LIST, async () => {
                    const data = await rpc.priceCatalogList()
                    return okResult(ctx.scope, data, CreditEndpoint.ADMIN_PRICE_CATALOG_LIST)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.adminPacksList,
            guards: adminReadGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.ADMIN_PACKS_LIST, async () => {
                    const data = await rpc.packList()
                    return okResult(ctx.scope, data, CreditEndpoint.ADMIN_PACKS_LIST)
                }),
        },
    ]
}
