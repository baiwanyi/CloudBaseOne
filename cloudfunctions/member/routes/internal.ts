/**
 * 内部面路由：仅供服务端云函数识别/建档会员并幂等写入三条账本。
 * 复用约定：入参经 zod schema 校验，账本写入复用 member_*_apply；操作人缺省记为 internal:<keyId>。
 * 关键约束：仅接受内部管理密钥；租户由固定单租户回填；输出不返回完整 openid 与手机号密文。
 */
import {
    customerResolveSchema,
    customerUpsertSchema,
    growthApplySchema,
    parseBody,
    pointApplySchema,
    walletApplySchema,
} from './fields'
import {
    MEMBER_ACTIONS,
    MEMBER_PATHS,
    compactPayload,
    handleRoute,
    internalGuards,
    type MemberRoute,
} from './shared'
import type { MemberRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { toMemberItem } from '../lib/dto'
import { okResult, type MemberPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createInternalRoutes(rpc: MemberRpc): readonly MemberRoute[] {
    return [
        {
            method: 'POST',
            path: MEMBER_PATHS.internalCustomerResolve,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, MEMBER_ACTIONS.customerResolve, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { openid } = parseBody(customerResolveSchema, ctx.request)
                    const row = await rpc.customerResolve(tenantId, openid)
                    return okResult(
                        ctx.scope,
                        { item: row === null ? null : toMemberItem(row) },
                        MEMBER_ACTIONS.customerResolve,
                    )
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.internalCustomerUpsert,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, MEMBER_ACTIONS.customerUpsert, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { openid, ...rest } = parseBody(customerUpsertSchema, ctx.request)
                    const row = await rpc.customerUpsert(tenantId, openid, compactPayload(rest))
                    return okResult(ctx.scope, { item: toMemberItem(row) }, MEMBER_ACTIONS.customerUpsert)
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.internalGrowthApply,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, MEMBER_ACTIONS.growthApply, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(growthApplySchema, ctx.request)
                    const data = await rpc.growthApply(tenantId, {
                        ...input,
                        operator: input.operator ?? ctx.scope.operator,
                    })
                    return okResult(ctx.scope, data, MEMBER_ACTIONS.growthApply)
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.internalPointApply,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, MEMBER_ACTIONS.pointApply, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(pointApplySchema, ctx.request)
                    const data = await rpc.pointApply(tenantId, {
                        ...input,
                        operator: input.operator ?? ctx.scope.operator,
                    })
                    return okResult(ctx.scope, data, MEMBER_ACTIONS.pointApply)
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.internalWalletApply,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, MEMBER_ACTIONS.walletApply, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(walletApplySchema, ctx.request)
                    const data = await rpc.walletApply(tenantId, {
                        ...input,
                        operator: input.operator ?? ctx.scope.operator,
                    })
                    return okResult(ctx.scope, data, MEMBER_ACTIONS.walletApply)
                }),
        },
    ]
}
