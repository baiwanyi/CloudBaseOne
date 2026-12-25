/**
 * 代理商域公开只读路由：供小程序展示代理商可见商品范围。
 * 复用约定：免会话，仅 publicGuards 限流与租户解析；不返回佣金比例与审计字段。
 * 关键约束：仅用于商品范围展示，不用于鉴权提权或结算。
 */
import { z } from 'zod'
import { parseBody } from './fields'
import { AGENT_PATHS, handleRoute, publicGuards, type AgentRoute } from './shared'
import type { AgentRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { AgentPublicEndpoint } from '../../../modules/agent/agent.contracts'
import { okResult, type AgentPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const agentIdSchema = z.object({ agentId: z.number().int().positive() })

export function createPublicRoutes(rpc: AgentRpc): readonly AgentRoute[] {
    return [
        {
            method: 'POST',
            path: AGENT_PATHS.publicScopes,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<AgentPayload>> =>
                handleRoute(ctx.scope, AgentPublicEndpoint.SCOPES, async () => {
                    const input = parseBody(agentIdSchema, ctx.request)
                    const items = await rpc.publicScopes(requireTenant(ctx.scope), input.agentId)
                    return okResult(ctx.scope, { items }, AgentPublicEndpoint.SCOPES)
                }),
        },
    ]
}
