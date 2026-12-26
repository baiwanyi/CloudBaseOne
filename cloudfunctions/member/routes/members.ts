/**
 * 会员域管理路由：会员列表、详情与三条账本流水分页查询。
 * 复用约定：主体经 member_customer_list/get、余额经 member_balance_get、流水经 member_ledger_list；
 * 字段由 zod 白名单校验，主体输出统一脱敏。
 * 关键约束：全部端点需会话 member:read 权限；不存在会员统一 404。
 */
import { parseBody, memberIdSchema, memberLedgerListSchema, memberListSchema } from './fields'
import {
    MEMBER_ACTIONS,
    MEMBER_PATHS,
    handleRoute,
    readGuards,
    type MemberRoute,
} from './shared'
import type { MemberRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { toMemberItem } from '../lib/dto'
import { MemberRequestError, MEMBER_MESSAGES, okResult, type MemberPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createMemberRoutes(rpc: MemberRpc): readonly MemberRoute[] {
    return [
        {
            method: 'POST',
            path: MEMBER_PATHS.membersList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, MEMBER_ACTIONS.list, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(memberListSchema, ctx.request)
                    const offset = (input.page - 1) * input.pageSize
                    const result = await rpc.customerList(
                        tenantId,
                        input.keyword ?? '',
                        input.pageSize,
                        offset,
                    )
                    return okResult(
                        ctx.scope,
                        {
                            items: result.list.map(toMemberItem),
                            total: result.total,
                            page: input.page,
                            pageSize: input.pageSize,
                        },
                        MEMBER_ACTIONS.list,
                    )
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.membersGet,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, MEMBER_ACTIONS.detail, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(memberIdSchema, ctx.request)
                    const row = await rpc.customerGet(tenantId, id)
                    if (row === null) throw new MemberRequestError(404, 'NOT_FOUND', MEMBER_MESSAGES.notFound)
                    const balance = await rpc.balanceGet(tenantId, id)
                    return okResult(
                        ctx.scope,
                        { item: toMemberItem(row), balance },
                        MEMBER_ACTIONS.detail,
                    )
                }),
        },
        {
            method: 'POST',
            path: MEMBER_PATHS.membersLedgerList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<MemberPayload>> =>
                handleRoute(ctx.scope, MEMBER_ACTIONS.ledger, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(memberLedgerListSchema, ctx.request)
                    const offset = (input.page - 1) * input.pageSize
                    const result = await rpc.ledgerList(
                        tenantId,
                        input.customerId,
                        input.ledger,
                        input.pageSize,
                        offset,
                    )
                    return okResult(
                        ctx.scope,
                        {
                            items: result.list,
                            total: result.total,
                            page: input.page,
                            pageSize: input.pageSize,
                        },
                        MEMBER_ACTIONS.ledger,
                    )
                }),
        },
    ]
}
