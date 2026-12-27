/**
 * 路由公共构造：物流函数统一的路由类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：管理读端点用 logistics:read、写端点用 logistics:update；回调面仅限流 + 验签；租户由固定单租户回填。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { LogisticsPermission } from '../../../modules/logistics/logistics.contracts'
import { normalizeRouteError, type LogisticsPayload } from '../lib/response'
import {
    createCallbackSignatureGuard,
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    type LogisticsScope,
} from '../middleware'

export type LogisticsRoute = RouteDefinition<LogisticsScope, LogisticsPayload>

/** 公开只读守卫：限流与固定单租户，身份由 scene_token 在 handler 内验证 */
export function publicGuards(): readonly HttpGuard<LogisticsScope>[] {
    return [createRateGuard('public'), createTenantGuard()]
}

export function readGuards(): readonly HttpGuard<LogisticsScope>[] {
    return [createCidrGuard(), createJsonGuard(), createRateGuard('read'), createSessionGuard(LogisticsPermission.READ), createTenantGuard()]
}

export function writeGuards(): readonly HttpGuard<LogisticsScope>[] {
    return [createCidrGuard(), createJsonGuard(), createRateGuard('write'), createSessionGuard(LogisticsPermission.UPDATE), createTenantGuard()]
}

/** 回调守卫：来源 IP 限流 + 回调验签（不校验会话） */
export function callbackGuards(): readonly HttpGuard<LogisticsScope>[] {
    return [createRateGuard('callback'), createCallbackSignatureGuard()]
}

export function handleRoute(
    scope: LogisticsScope,
    action: string,
    run: () => Promise<DispatchResult<LogisticsPayload>>,
): Promise<DispatchResult<LogisticsPayload>> {
    scope.action = action
    return run()
}

export const logisticsNormalizer = createEnvelopeNormalizer<LogisticsPayload, LogisticsScope>({
    mapError: (error, scope): NormalizedFailure<LogisticsPayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<LogisticsPayload> => normalizeRouteError(error, scope),
})

export const LOGISTICS_PATHS = {
    accountsList: '/accounts/list',
    accountsUpsert: '/accounts/upsert',
    accountsUnbind: '/accounts/unbind',
    deliveriesList: '/deliveries/list',
    deliveryGet: '/deliveries/get',
    deliveryCreate: '/deliveries/create',
    deliveryTransition: '/deliveries/transition',
    printRecordsList: '/print/records/list',
    printRecordCreate: '/print/records/create',
    callback: '/callback',
    customerDeliveryGet: '/public/deliveries/get',
} as const
