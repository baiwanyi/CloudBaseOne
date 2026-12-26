/**
 * 路由汇总：把会员管理读端点与内部账本写入端点组装为一张路由表。
 * 复用约定：各组路由通过工厂注入 RPC 端口，本文件只做拼接。
 * 关键约束：管理读端点统一 member:read 守卫，内部端点统一内部密钥守卫。
 */
import { createCouponRoutes } from './coupons'
import { createEngagementRoutes } from './engagement'
import { createInternalRoutes } from './internal'
import { createMemberRoutes } from './members'
import type { MemberRpc } from '../lib/rpc'
import type { MemberRoute } from './shared'

export function buildRoutes(rpc: MemberRpc): readonly MemberRoute[] {
    return [
        ...createMemberRoutes(rpc),
        ...createInternalRoutes(rpc),
        ...createCouponRoutes(rpc),
        ...createEngagementRoutes(rpc),
    ]
}
