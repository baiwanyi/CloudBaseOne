/**
 * 路由公共构造：代理商体系函数统一的路由类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：全部端点需会话鉴权，读用 AGENT_READ、写用 AGENT_UPDATE；租户由固定单租户回填。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import type { SessionAuthStore } from '../lib/session-auth'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { AgentPermission } from '../../../modules/agent/agent.contracts'
import { normalizeRouteError, type AgentPayload } from '../lib/response'
import {
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    type AgentScope,
} from '../middleware'

export type AgentRoute = RouteDefinition<AgentScope, AgentPayload>

/** 读取类守卫组合：来源 → JSON → 限流 → 会话 AGENT_READ → 租户 */
/** 公开只读守卫：限流与固定单租户，不校验会话与权限码；数据过滤由公开 RPC 强制 */
export function publicGuards(): readonly HttpGuard<AgentScope>[] {
    return [createRateGuard('public'), createTenantGuard()]
}

export function readGuards(store: SessionAuthStore): readonly HttpGuard<AgentScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('read'),
        createSessionGuard(AgentPermission.READ, store),
        createTenantGuard(),
    ]
}

/** 写入类守卫组合：来源 → JSON → 限流 → 会话 AGENT_UPDATE → 租户 */
export function writeGuards(store: SessionAuthStore): readonly HttpGuard<AgentScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('write'),
        createSessionGuard(AgentPermission.UPDATE, store),
        createTenantGuard(),
    ]
}

export function handleRoute(
    scope: AgentScope,
    action: string,
    run: () => Promise<DispatchResult<AgentPayload>>,
): Promise<DispatchResult<AgentPayload>> {
    scope.action = action
    return run()
}

export const agentNormalizer = createEnvelopeNormalizer<AgentPayload, AgentScope>({
    mapError: (error, scope): NormalizedFailure<AgentPayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<AgentPayload> => normalizeRouteError(error, scope),
})

/** 函数内路由路径：与 pathPrefix=/agent 拼接后对应契约端点 */
export const AGENT_PATHS = {
    scopesList: '/scopes/list',
    scopesUpsert: '/scopes/upsert',
    scopesDelete: '/scopes/delete',
    publicScopes: '/public/scopes',
} as const
