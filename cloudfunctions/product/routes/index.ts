/**
 * 路由汇总：把分类品牌属性、商品与库存端点组装为一张路由表。
 * 复用约定：各组路由通过工厂注入 RPC 端口与会话数据源，本文件只做拼接。
 * 关键约束：全部端点共享同一套会话权限守卫，无公开面端点。
 */
import type { SceneCustomerVerifier } from '@packages/fn'
import { createCatalogRoutes } from './catalog'
import { createCustomerRoutes } from './customer'
import { createExtensionRoutes } from './extensions'
import { createMallRoutes } from './mall'
import { createProductRoutes } from './products'
import { createPublicRoutes } from './public'
import { createReviewRoutes } from './reviews'
import type { ProductRpc } from '../lib/rpc'
import type { ProductRoute } from './shared'

export function buildRoutes(rpc: ProductRpc, verifier?: SceneCustomerVerifier): readonly ProductRoute[] {
    return [
        ...createPublicRoutes(rpc),
        ...createMallRoutes(rpc),
        ...createCatalogRoutes(rpc),
        ...createProductRoutes(rpc),
        ...createExtensionRoutes(rpc),
        ...createReviewRoutes(rpc),
        ...(verifier ? createCustomerRoutes(rpc, verifier) : []),
    ]
}
