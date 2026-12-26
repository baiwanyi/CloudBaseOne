/**
 * 会员互动路由：等级权益查询、每日签到与积分过期扫描。
 * 复用约定：字段经 zod 校验，数据经 MemberRpc；等级读用 member:read，签到与过期走内部密钥。
 * 关键约束：签到日期与积分过期由服务端判定，重复签到与重复过期扫描均幂等。
 */
import { memberCheckinSchema, memberLevelGetSchema, memberPointExpireSchema, parseBody } from './fields'
import { handleRoute, internalGuards, MEMBER_PATHS, readGuards, type MemberRoute } from './shared'
import type { MemberRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { MemberEndpoint } from '../../../modules/member/member.contracts'
import { okResult, type MemberPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createEngagementRoutes(rpc: MemberRpc): readonly MemberRoute[] {
    return [
        {
            method: 'POST',
            path: MEMBER_PATHS.membersLevelGet,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, MemberEndpoint.MEMBERS_LEVEL_GET, async () => {
                    const { customerId } = parseBody(memberLevelGetSchema, ctx.request)
                    const data = await rpc.memberLevelGet(requireTenant(ctx.scope), customerId)
                    return okResult(ctx.scope, { item: data }, MemberEndpoint.MEMBERS_LEVEL_GET)
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.internalCheckin,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, MemberEndpoint.INTERNAL_CHECKIN, async () => {
                    const input = parseBody(memberCheckinSchema, ctx.request)
                    const data = await rpc.memberCheckin(
                        requireTenant(ctx.scope),
                        input.customerId,
                        input.checkinDate ?? null,
                    )
                    return okResult(ctx.scope, data, MemberEndpoint.INTERNAL_CHECKIN)
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.internalPointExpire,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, MemberEndpoint.INTERNAL_POINT_EXPIRE, async () => {
                    const { limit } = parseBody(memberPointExpireSchema, ctx.request)
                    const data = await rpc.memberPointExpire(requireTenant(ctx.scope), limit)
                    return okResult(ctx.scope, data, MemberEndpoint.INTERNAL_POINT_EXPIRE)
                }),
        },
    ]
}
