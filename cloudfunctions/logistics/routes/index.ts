/**
 * 路由汇总：把物流账号、运单、打印记录与回调端点组装为一张路由表。
 * 复用约定：路由通过工厂注入 RPC 端口，本文件只做拼接。
 * 关键约束：读端点统一 logistics:read、写端点统一 logistics:update 守卫，回调端点仅限流与验签。
 */
import type { SceneCustomerVerifier } from '@packages/fn'
import { createCallbackRoutes } from './callbacks'
import { createCustomerRoutes } from './customer'
import { createLogisticsRoutes } from './logistics'
import type { LogisticsRpc } from '../lib/rpc'
import type { LogisticsRoute } from './shared'

export function buildRoutes(rpc: LogisticsRpc, verifier?: SceneCustomerVerifier): readonly LogisticsRoute[] {
    return [
        ...createLogisticsRoutes(rpc),
        ...createCallbackRoutes(rpc),
        ...(verifier ? createCustomerRoutes(rpc, verifier) : []),
    ]
}
