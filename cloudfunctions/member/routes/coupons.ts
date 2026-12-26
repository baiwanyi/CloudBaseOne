/**
 * 优惠券路由：模板管理、发放、统计与内部领券/核销/回退/过期扫描。
 * 复用约定：字段经 zod 校验，数据经 MemberRpc；管理面用 coupon:read/coupon:manage，内部面用内部密钥。
 * 关键约束：核销抵扣金额由服务端重算，身份与租户由守卫注入，不接受请求体伪造。
 */
import {
    couponExpireSchema,
    couponGrantSchema,
    couponMyListSchema,
    couponRefundSchema,
    couponTemplateListSchema,
    couponTemplateUpsertSchema,
    couponUseSchema,
    parseBody,
} from './fields'
import {
    MEMBER_PATHS,
    couponReadGuards,
    couponWriteGuards,
    handleRoute,
    internalGuards,
    type MemberRoute,
} from './shared'
import type { MemberRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { CouponEndpoint } from '../../../modules/member/member.contracts'
import { okResult, type MemberPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createCouponRoutes(rpc: MemberRpc): readonly MemberRoute[] {
    return [
        {
            method: 'POST',
            path: MEMBER_PATHS.couponTemplateList,
            guards: couponReadGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, CouponEndpoint.TEMPLATE_LIST, async () => {
                    const input = parseBody(couponTemplateListSchema, ctx.request)
                    const data = await rpc.couponTemplateList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CouponEndpoint.TEMPLATE_LIST)
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.couponTemplateUpsert,
            guards: couponWriteGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, CouponEndpoint.TEMPLATE_UPSERT, async () => {
                    const input = parseBody(couponTemplateUpsertSchema, ctx.request)
                    const data = await rpc.couponTemplateUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CouponEndpoint.TEMPLATE_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.couponIssue,
            guards: couponWriteGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, CouponEndpoint.ISSUE, async () => {
                    const input = parseBody(couponGrantSchema, ctx.request)
                    const data = await rpc.couponIssue(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CouponEndpoint.ISSUE)
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.couponStats,
            guards: couponReadGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, CouponEndpoint.STATS, async () => {
                    const data = await rpc.couponStats(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, CouponEndpoint.STATS)
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.couponMyList,
            guards: couponReadGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, CouponEndpoint.MY_LIST, async () => {
                    const input = parseBody(couponMyListSchema, ctx.request)
                    const data = await rpc.couponMyList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CouponEndpoint.MY_LIST)
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.internalCouponReceive,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, CouponEndpoint.INTERNAL_RECEIVE, async () => {
                    const input = parseBody(couponGrantSchema, ctx.request)
                    const data = await rpc.couponReceive(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CouponEndpoint.INTERNAL_RECEIVE)
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.internalCouponUse,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, CouponEndpoint.INTERNAL_USE, async () => {
                    const input = parseBody(couponUseSchema, ctx.request)
                    const data = await rpc.couponUse(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CouponEndpoint.INTERNAL_USE)
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.internalCouponRefund,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, CouponEndpoint.INTERNAL_REFUND, async () => {
                    const input = parseBody(couponRefundSchema, ctx.request)
                    const data = await rpc.couponRefund(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CouponEndpoint.INTERNAL_REFUND)
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.internalCouponExpire,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, CouponEndpoint.INTERNAL_EXPIRE, async () => {
                    const { limit } = parseBody(couponExpireSchema, ctx.request)
                    const data = await rpc.couponExpire(requireTenant(ctx.scope), limit)
                    return okResult(ctx.scope, data, CouponEndpoint.INTERNAL_EXPIRE)
                }),
        },
    ]
}
