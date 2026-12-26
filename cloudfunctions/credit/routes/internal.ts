/**
 * 积分内部路由：发放、消费预留、提交与回滚（供业务云函数内部调用）。
 * 复用约定：入参经 zod 校验，租户由固定单租户回填；积分单价与消耗金额一律服务端计算。
 * 关键约束：内部密钥鉴权；预留命中幂等键返回既有结果；余额不足按策略返回 422 INSUFFICIENT_CREDIT。
 */
import { consumeIdentifySchema, grantSchema, packApplySchema, parseBody, reserveSchema } from './fields'
import { CREDIT_PATHS, handleRoute, internalGuards, type CreditRoute } from './shared'
import type { CreditRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { CreditEndpoint } from '../../../modules/credit/credit.contracts'
import { okResult, type CreditPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createInternalRoutes(rpc: CreditRpc): readonly CreditRoute[] {
    return [
        {
            method: 'POST',
            path: CREDIT_PATHS.internalGrant,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.INTERNAL_GRANT, async () => {
                    const input = parseBody(grantSchema, ctx.request)
                    const data = await rpc.grant(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CreditEndpoint.INTERNAL_GRANT)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.internalReserve,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.INTERNAL_RESERVE, async () => {
                    const input = parseBody(reserveSchema, ctx.request)
                    const data = await rpc.reserve(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CreditEndpoint.INTERNAL_RESERVE)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.internalCommit,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.INTERNAL_COMMIT, async () => {
                    const input = parseBody(consumeIdentifySchema, ctx.request)
                    const data = await rpc.commit(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CreditEndpoint.INTERNAL_COMMIT)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.internalRollback,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.INTERNAL_ROLLBACK, async () => {
                    const input = parseBody(consumeIdentifySchema, ctx.request)
                    const data = await rpc.release(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CreditEndpoint.INTERNAL_ROLLBACK)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.internalPack,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.INTERNAL_PACK, async () => {
                    const input = parseBody(packApplySchema, ctx.request)
                    const data = await rpc.packApply(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CreditEndpoint.INTERNAL_PACK)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.internalReconcile,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.INTERNAL_RECONCILE, async () => {
                    const data = await rpc.reconcile(requireTenant(ctx.scope))
                    if (!data.consistent) {
                        console.info(
                            JSON.stringify({
                                '[credit][对账]': '积分账本存在差异',
                                issues: data.issues.map((item) => item.code),
                            }),
                        )
                    }
                    return okResult(ctx.scope, data, CreditEndpoint.INTERNAL_RECONCILE)
                }),
        },
    ]
}
