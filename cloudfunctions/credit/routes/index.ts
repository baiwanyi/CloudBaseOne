/**
 * 路由汇总：把积分内部端点与管理端点组装为一张路由表。
 * 复用约定：路由通过工厂注入 RPC 端口，本文件只做拼接。
 * 关键约束：内部端点统一内部密钥守卫，管理读端点 credit:read、写端点 credit:manage。
 */
import { createAdminRoutes } from './admin'
import { createCampaignRoutes } from './campaign'
import { createInternalRoutes } from './internal'
import type { CreditRpc } from '../lib/rpc'
import type { CreditRoute } from './shared'

export function buildRoutes(rpc: CreditRpc): readonly CreditRoute[] {
    return [...createInternalRoutes(rpc), ...createAdminRoutes(rpc), ...createCampaignRoutes(rpc)]
}
