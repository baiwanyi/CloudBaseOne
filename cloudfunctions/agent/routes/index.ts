/**
 * 路由汇总：把代理商体系管理端点组装为一张路由表。
 * 复用约定：各组路由通过工厂注入 RPC 端口与会话数据源，本文件只做拼接。
 * 关键约束：公开面仅限流与租户解析且只读白名单，管理面走会话权限守卫。
 */
import { createPublicRoutes } from './public'
import { createAgentScopeRoutes } from './scopes'
import type { AgentRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { AgentRoute } from './shared'

export function buildRoutes(rpc: AgentRpc, store: SessionAuthStore): readonly AgentRoute[] {
    return [...createPublicRoutes(rpc), ...createAgentScopeRoutes(rpc, store)]
}
