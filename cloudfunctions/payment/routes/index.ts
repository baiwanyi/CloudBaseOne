/**
 * 路由汇总：把支付记录、退款、对账配置与回调端点组装为一张路由表。
 * 复用约定：管理面与回调面守卫独立，回调端点不走会话鉴权。
 * 关键约束：回调面在支付凭证未就绪时明确拒绝，不静默放行。
 */
import type { SceneCustomerVerifier } from '@packages/fn'
import { createCallbackRoutes } from './callbacks'
import { createConfigRoutes } from './config'
import { createCustomerRoutes } from './customer'
import { createPaymentRoutes } from './payments'
import { createPublicRoutes } from './public'
import { createRefundRoutes } from './refunds'
import type { WechatPayCredentials } from '../lib/config'
import type { PaymentRpc } from '../lib/rpc'
import type { PaymentRoute } from './shared'

export function buildRoutes(
    rpc: PaymentRpc,
    credentials: WechatPayCredentials | null,
    verifier?: SceneCustomerVerifier,
): readonly PaymentRoute[] {
    return [
        ...createPublicRoutes(rpc),
        ...createPaymentRoutes(rpc),
        ...createRefundRoutes(rpc),
        ...createConfigRoutes(rpc),
        ...createCallbackRoutes(rpc, credentials),
        ...(verifier ? createCustomerRoutes(rpc, credentials, verifier) : []),
    ]
}
