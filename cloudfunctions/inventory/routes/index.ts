/**
 * 路由汇总：把库存查询、写入与配方端点组装为一张路由表。
 * 复用约定：各组路由通过工厂注入 RPC 端口，本文件只做拼接。
 * 关键约束：读端点统一 stock:read、写端点统一 stock:update 守卫，无公开面端点。
 */
import { createQueryRoutes } from './queries'
import { createRecipeRoutes } from './recipes'
import { createWriteRoutes } from './writes'
import type { InventoryRpc } from '../lib/rpc'
import type { InventoryRoute } from './shared'

export function buildRoutes(rpc: InventoryRpc): readonly InventoryRoute[] {
    return [...createQueryRoutes(rpc), ...createWriteRoutes(rpc), ...createRecipeRoutes(rpc)]
}
