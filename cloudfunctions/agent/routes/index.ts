/**
 * 路由汇总：把代理商体系管理端点组装为一张路由表。
 * 复用约定：各组路由通过工厂注入 RPC 端口与会话数据源，本文件只做拼接。
 * 关键约束：全部端点共享同一套会话权限守卫，无公开面端点。
 */
import { createAgentScopeRoutes } from './scopes'
import type { AgentRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { AgentRoute } from './shared'

export function buildRoutes(rpc: AgentRpc, store: SessionAuthStore): readonly AgentRoute[] {
    return [...createAgentScopeRoutes(rpc, store)]
}
