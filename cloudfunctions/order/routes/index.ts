/**
 * 路由汇总：把订单履约管理端点组装为一张路由表。
 * 复用约定：各组路由通过工厂注入 RPC 端口与会话数据源，本文件只做拼接。
 * 关键约束：公开面仅限流与租户解析且只读白名单，管理面走会话权限守卫。
 */
import type { CreditClient, SceneCustomerVerifier } from '@packages/fn'
import { createAfterSaleRoutes } from './after-sale'
import { createCustomerRoutes } from './customer'
import { createOrderRoutes } from './orders'
import { createPosRoutes } from './pos'
import { createPublicRoutes } from './public'
import { createTableRoutes } from './tables'
import type { OrderRpc } from '../lib/rpc'
import type { OrderRoute } from './shared'

export function buildRoutes(
    rpc: OrderRpc,
    credit: CreditClient | null = null,
    verifier?: SceneCustomerVerifier,
): readonly OrderRoute[] {
    return [
        ...createPublicRoutes(rpc, credit),
        ...createOrderRoutes(rpc, credit),
        ...createAfterSaleRoutes(rpc),
        ...createPosRoutes(rpc),
        ...createTableRoutes(rpc),
        ...(verifier ? createCustomerRoutes(rpc, verifier) : []),
    ]
}
