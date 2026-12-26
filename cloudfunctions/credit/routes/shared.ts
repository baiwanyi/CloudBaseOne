/**
 * 路由公共构造：积分函数统一的路由类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：管理读端点用 credit:read、写端点用 credit:manage，内部端点用内部密钥；租户由固定单租户回填。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { CreditPermission } from '../../../modules/credit/credit.contracts'
import { normalizeRouteError, type CreditPayload } from '../lib/response'
import {
    createCidrGuard,
    createInternalGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    type CreditScope,
} from '../middleware'

export type CreditRoute = RouteDefinition<CreditScope, CreditPayload>

export function adminReadGuards(): readonly HttpGuard<CreditScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('read'),
        createSessionGuard(CreditPermission.READ),
        createTenantGuard(),
    ]
}

export function adminWriteGuards(): readonly HttpGuard<CreditScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('write'),
        createSessionGuard(CreditPermission.MANAGE),
        createTenantGuard(),
    ]
}

export function internalGuards(): readonly HttpGuard<CreditScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('internal'),
        createInternalGuard(),
        createTenantGuard(),
    ]
}

export function handleRoute(
    scope: CreditScope,
    action: string,
    run: () => Promise<DispatchResult<CreditPayload>>,
): Promise<DispatchResult<CreditPayload>> {
    scope.action = action
    return run()
}

export const creditNormalizer = createEnvelopeNormalizer<CreditPayload, CreditScope>({
    mapError: (error, scope): NormalizedFailure<CreditPayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<CreditPayload> => normalizeRouteError(error, scope),
})

export const CREDIT_PATHS = {
    internalGrant: '/internal/grant',
    internalReserve: '/internal/reserve',
    internalCommit: '/internal/commit',
    internalRollback: '/internal/rollback',
    internalPack: '/internal/pack',
    internalReconcile: '/internal/reconcile',
    adminBalance: '/admin/balance',
    adminPolicyGet: '/admin/policy/get',
    adminPolicyUpsert: '/admin/policy/upsert',
    adminPriceCatalogList: '/admin/price-catalog/list',
    adminPacksList: '/admin/packs/list',
    adminCampaignList: '/admin/campaign/list',
    adminCampaignClaim: '/admin/campaign/claim',
    adminLedgerList: '/admin/ledger/list',
    adminTrend: '/admin/trend',
    adminExport: '/admin/export',
    adminLedgerPlatform: '/admin/ledger-platform',
    internalCampaignClaim: '/internal/campaign/claim',
} as const
