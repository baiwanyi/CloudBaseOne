/**
 * 路由汇总：把支付记录、退款、对账配置与回调端点组装为一张路由表。
 * 复用约定：管理面与回调面守卫独立，回调端点不走会话鉴权。
 * 关键约束：回调面在支付凭证未就绪时明确拒绝，不静默放行。
 */
import { createCallbackRoutes } from './callbacks'
import { createConfigRoutes } from './config'
import { createPaymentRoutes } from './payments'
import { createPublicRoutes } from './public'
import { createRefundRoutes } from './refunds'
import type { WechatPayCredentials } from '../lib/config'
import type { PaymentRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { PaymentRoute } from './shared'

export function buildRoutes(
    rpc: PaymentRpc,
    store: SessionAuthStore,
    credentials: WechatPayCredentials | null,
): readonly PaymentRoute[] {
    return [
        ...createPublicRoutes(rpc),
        ...createPaymentRoutes(rpc, store),
        ...createRefundRoutes(rpc, store),
        ...createConfigRoutes(rpc, store),
        ...createCallbackRoutes(rpc, credentials),
    ]
}
