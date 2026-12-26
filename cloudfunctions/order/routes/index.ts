/**
 * 路由汇总：把订单履约管理端点组装为一张路由表。
 * 复用约定：各组路由通过工厂注入 RPC 端口与会话数据源，本文件只做拼接。
 * 关键约束：公开面仅限流与租户解析且只读白名单，管理面走会话权限守卫。
 */
import { createOrderRoutes } from './orders'
import { createPublicRoutes } from './public'
import type { CreditClient } from '../lib/credit-client'
import type { OrderRpc } from '../lib/rpc'
import type { OrderRoute } from './shared'

export function buildRoutes(rpc: OrderRpc, credit: CreditClient | null = null): readonly OrderRoute[] {
    return [...createPublicRoutes(rpc), ...createOrderRoutes(rpc, credit)]
}
