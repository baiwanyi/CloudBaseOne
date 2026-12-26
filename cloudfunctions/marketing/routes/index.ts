/**
 * 路由汇总：把营销活动管理端点与内部优惠计算端点组装为一张路由表。
 * 复用约定：各组路由通过工厂注入 RPC 端口，本文件只做拼接。
 * 关键约束：管理面走会话权限守卫，内部面走内部密钥守卫。
 */
import { createGrowthRoutes } from './growth'
import { createPromotionRoutes } from './promotions'
import type { MarketingRpc } from '../lib/rpc'
import type { MarketingRoute } from './shared'

export function buildRoutes(rpc: MarketingRpc): readonly MarketingRoute[] {
    return [...createPromotionRoutes(rpc), ...createGrowthRoutes(rpc)]
}
