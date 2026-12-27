/**
 * 路由公共构造：营销函数统一的路由类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：管理面分别按 promotion:read 与 promotion:manage 鉴权，内部面按内部管理密钥鉴权。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { MarketingPermission } from '../../../modules/marketing/marketing.contracts'
import { normalizeRouteError, type MarketingPayload } from '../lib/response'
import {
    createCidrGuard,
    createInternalGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    type MarketingScope,
} from '../middleware'

export type MarketingRoute = RouteDefinition<MarketingScope, MarketingPayload>

/** 公开只读守卫：限流与固定租户，不校验会话与权限码 */
export function publicGuards(): readonly HttpGuard<MarketingScope>[] {
    return [createRateGuard('public'), createTenantGuard()]
}

/** 读守卫组合：来源 → JSON → 限流 → 会话 promotion:read → 租户 */
export function readGuards(): readonly HttpGuard<MarketingScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('read'),
        createSessionGuard(MarketingPermission.READ),
        createTenantGuard(),
    ]
}

/** 写守卫组合：来源 → JSON → 限流 → 会话 promotion:manage → 租户 */
export function writeGuards(): readonly HttpGuard<MarketingScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('write'),
        createSessionGuard(MarketingPermission.MANAGE),
        createTenantGuard(),
    ]
}

/** 内部守卫组合：来源 → JSON → 限流 → 内部密钥 → 租户 */
export function internalGuards(): readonly HttpGuard<MarketingScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('internal'),
        createInternalGuard(),
        createTenantGuard(),
    ]
}

export function handleRoute(
    scope: MarketingScope,
    action: string,
    run: () => Promise<DispatchResult<MarketingPayload>>,
): Promise<DispatchResult<MarketingPayload>> {
    scope.action = action
    return run()
}

export const marketingNormalizer = createEnvelopeNormalizer<MarketingPayload, MarketingScope>({
    mapError: (error, scope): NormalizedFailure<MarketingPayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<MarketingPayload> => normalizeRouteError(error, scope),
})

/** 函数内路由路径：与 pathPrefix=/marketing 拼接后对应契约端点 */
export const MARKETING_PATHS = {
    promotionList: '/promotion/list',
    promotionUpsert: '/promotion/upsert',
    internalPromotionCalc: '/internal/promotion/calc',
    internalPromotionApply: '/internal/promotion/apply',
    publicSceneVisit: '/public/scene/visit',
    publicQuoteGet: '/public/quote/get',
    publicMerchantProfile: '/public/merchant/profile',
    sceneStats: '/scene/stats',
    sceneCodes: '/scene/codes',
    agentLevels: '/agent/levels',
    agents: '/agents',
    agentCommissionApply: '/agent/commission/apply',
    agentWithdrawAudit: '/agent/withdraw/audit',
    collections: '/collections',
    collectionParticipants: '/collections/participants',
    quotesUpsert: '/quotes/upsert',
    agentLevelsList: '/agent/levels/list',
    agentsList: '/agents/list',
    agentWithdrawList: '/agent/withdraw/list',
    collectionsList: '/collections/list',
    customerCollectionResolve: '/public/collection/resolve',
    customerCollectionSubmit: '/public/collection/submit',
    customerCollectionRecords: '/public/collection/my-records',
    customerAgentApply: '/public/agent/apply',
    customerAgentResolve: '/public/agent/resolve',
    customerAgentDashboard: '/public/agent/dashboard',
} as const
