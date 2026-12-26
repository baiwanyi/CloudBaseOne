/**
 * 路由公共构造：会员函数统一的路由类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：管理读端点用 member:read，内部账本写入仅接受内部管理密钥；租户由固定单租户回填。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { CouponPermission, MemberPermission } from '../../../modules/member/member.contracts'
import { normalizeRouteError, type MemberPayload } from '../lib/response'
import {
    createCidrGuard,
    createInternalGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    type MemberScope,
} from '../middleware'

export type MemberRoute = RouteDefinition<MemberScope, MemberPayload>

/** 管理读守卫组合：来源 → JSON → 限流 → 会话 member:read → 租户 */
export function readGuards(): readonly HttpGuard<MemberScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('read'),
        createSessionGuard(MemberPermission.READ),
        createTenantGuard(),
    ]
}

/** 券读守卫组合：会话 coupon:read */
export function couponReadGuards(): readonly HttpGuard<MemberScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('read'),
        createSessionGuard(CouponPermission.READ),
        createTenantGuard(),
    ]
}

/** 券写守卫组合：会话 coupon:manage */
export function couponWriteGuards(): readonly HttpGuard<MemberScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('write'),
        createSessionGuard(CouponPermission.MANAGE),
        createTenantGuard(),
    ]
}

/** 内部守卫组合：来源 → JSON → 限流 → 内部管理密钥 → 租户 */
export function internalGuards(): readonly HttpGuard<MemberScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('internal'),
        createInternalGuard(),
        createTenantGuard(),
    ]
}

export function handleRoute(
    scope: MemberScope,
    action: string,
    run: () => Promise<DispatchResult<MemberPayload>>,
): Promise<DispatchResult<MemberPayload>> {
    scope.action = action
    return run()
}

export const memberNormalizer = createEnvelopeNormalizer<MemberPayload, MemberScope>({
    mapError: (error, scope): NormalizedFailure<MemberPayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<MemberPayload> => normalizeRouteError(error, scope),
})

/** 过滤掉值为 undefined 的键，避免 RPC 入参携带未定义字段 */
export function compactPayload(record: object): Record<string, unknown> {
    const result: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(record)) {
        if (value !== undefined) result[key] = value
    }
    return result
}

/** 函数内路由路径：与 pathPrefix=/member 拼接后对应契约端点 */
export const MEMBER_PATHS = {
    membersList: '/members/list',
    membersGet: '/members/get',
    membersLedgerList: '/members/ledger/list',
    internalCustomerResolve: '/internal/customer/resolve',
    internalCustomerUpsert: '/internal/customer/upsert',
    internalGrowthApply: '/internal/growth/apply',
    internalPointApply: '/internal/point/apply',
    internalWalletApply: '/internal/wallet/apply',
    couponTemplateList: '/coupon/template/list',
    couponTemplateUpsert: '/coupon/template/upsert',
    couponIssue: '/coupon/issue',
    couponStats: '/coupon/stats',
    couponMyList: '/coupon/my/list',
    internalCouponReceive: '/internal/coupon/receive',
    internalCouponUse: '/internal/coupon/use',
    internalCouponRefund: '/internal/coupon/refund',
    internalCouponExpire: '/internal/coupon/expire',
    membersLevelGet: '/members/level/get',
    internalCheckin: '/internal/checkin',
    internalPointExpire: '/internal/point/expire',
} as const

/** 内部路由 action 名称：用于完成日志与响应追踪 */
export const MEMBER_ACTIONS = {
    list: 'admin.member.list',
    detail: 'admin.member.detail',
    ledger: 'admin.member.ledger',
    customerResolve: 'internal.member.customerResolve',
    customerUpsert: 'internal.member.customerUpsert',
    growthApply: 'internal.member.growthApply',
    pointApply: 'internal.member.pointApply',
    walletApply: 'internal.member.walletApply',
} as const
