/**
 * 代理商商品范围路由：维护代理商可见商品范围与佣金比例。
 * 复用约定：入参经 zod 校验，数据经 RPC 端口，读用 agent:read、写用 agent:update。
 * 关键约束：范围类型 1=分类 2=品牌 3=编码商品，由数据库函数校验引用存在性。
 */
import { agentScopeListSchema, agentScopeUpsertSchema, idOnlySchema, parseBody } from './fields'
import { AGENT_PATHS, handleRoute, readGuards, writeGuards, type AgentRoute } from './shared'
import type { AgentRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { AgentEndpoint } from '../../../modules/agent/agent.contracts'
import { okResult, type AgentPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createAgentScopeRoutes(rpc: AgentRpc, store: SessionAuthStore): readonly AgentRoute[] {
    return [
        {
            method: 'POST',
            path: AGENT_PATHS.scopesList,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<AgentPayload>> =>
                handleRoute(ctx.scope, AgentEndpoint.SCOPES_LIST, async () => {
                    const input = parseBody(agentScopeListSchema, ctx.request)
                    const items = await rpc.agentScopeList(requireTenant(ctx.scope), input.agentId ?? null)
                    return okResult(ctx.scope, { items }, AgentEndpoint.SCOPES_LIST)
                }),
        },
        {
            method: 'POST',
            path: AGENT_PATHS.scopesUpsert,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<AgentPayload>> =>
                handleRoute(ctx.scope, AgentEndpoint.SCOPES_UPSERT, async () => {
                    const input = parseBody(agentScopeUpsertSchema, ctx.request)
                    const data = await rpc.agentScopeUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, AgentEndpoint.SCOPES_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: AGENT_PATHS.scopesDelete,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<AgentPayload>> =>
                handleRoute(ctx.scope, AgentEndpoint.SCOPES_DELETE, async () => {
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.agentScopeDelete(requireTenant(ctx.scope), id)
                    return okResult(ctx.scope, data, AgentEndpoint.SCOPES_DELETE)
                }),
        },
    ]
}
