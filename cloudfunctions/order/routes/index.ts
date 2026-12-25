/**
 * 路由汇总：把订单履约管理端点组装为一张路由表。
 * 复用约定：各组路由通过工厂注入 RPC 端口与会话数据源，本文件只做拼接。
 * 关键约束：全部端点共享同一套会话权限守卫，无公开面端点。
 */
import { createOrderRoutes } from './orders'
import type { OrderRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { OrderRoute } from './shared'

export function buildRoutes(rpc: OrderRpc, store: SessionAuthStore): readonly OrderRoute[] {
    return [...createOrderRoutes(rpc, store)]
}
