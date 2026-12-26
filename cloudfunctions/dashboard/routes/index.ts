/**
 * 路由汇总：把经营看板管理端点与内部触发端点组装为一张路由表。
 * 复用约定：各组路由通过工厂注入 RPC 端口，本文件只做拼接。
 * 关键约束：管理面走会话 dashboard:read 守卫，内部面走内部密钥守卫。
 */
import { createDashboardRoutes } from './dashboard'
import type { PrefetchCache } from '../lib/prefetch-cache'
import type { DashboardRpc } from '../lib/rpc'
import type { DashboardRoute } from './shared'

export function buildRoutes(rpc: DashboardRpc, cache?: PrefetchCache): readonly DashboardRoute[] {
    return [...createDashboardRoutes(rpc, cache)]
}
