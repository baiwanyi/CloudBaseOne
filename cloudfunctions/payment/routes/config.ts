/**
 * 对账与支付配置路由：对账差异列表、商户接入方式与结算账户掩码读取/更新。
 * 复用约定：仅返回掩码字段，完整卡号与支付密钥不进前端；配置变更需二次确认并留操作人。
 * 关键约束：读用 payment:read、写用 payment:update。
 */
import { configUpdateSchema, parseBody, reconciliationListSchema, reconciliationResolveSchema } from './fields'
import { handleRoute, PAYMENT_PATHS, readGuards, writeGuards, type PaymentRoute } from './shared'
import type { PaymentRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { PaymentEndpoint, type PaymentConfigItem } from '../../../modules/payment/payment.contracts'
import { okResult, type PaymentPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createConfigRoutes(rpc: PaymentRpc): readonly PaymentRoute[] {
    return [
        {
            method: 'POST',
            path: PAYMENT_PATHS.reconciliationList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.RECONCILIATION_LIST, async () => {
                    const input = parseBody(reconciliationListSchema, ctx.request)
                    const result = await rpc.reconciliationList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, result, PaymentEndpoint.RECONCILIATION_LIST)
                }),
        },
        {
            method: 'POST',
            path: PAYMENT_PATHS.reconciliationResolve,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.RECONCILIATION_RESOLVE, async () => {
                    const input = parseBody(reconciliationResolveSchema, ctx.request)
                    const data = await rpc.reconciliationResolve(requireTenant(ctx.scope), {
                        ...input,
                        operator: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, PaymentEndpoint.RECONCILIATION_RESOLVE)
                }),
        },
        {
            method: 'POST',
            path: PAYMENT_PATHS.configGet,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.CONFIG_GET, async () => {
                    const item = await rpc.configGet(requireTenant(ctx.scope))
                    const fallback: PaymentConfigItem = {
                        tenantId: requireTenant(ctx.scope),
                        accessMode: 'MP_MERCHANT',
                        mchIdMasked: null,
                        bankCardLast4: null,
                        bankName: null,
                        settlementStatus: 'PENDING_VERIFY',
                        authorizedAt: null,
                        updatedBy: null,
                        updatedAt: '',
                    }
                    return okResult(ctx.scope, { item: item ?? fallback }, PaymentEndpoint.CONFIG_GET)
                }),
        },
        {
            method: 'POST',
            path: PAYMENT_PATHS.configUpdate,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.CONFIG_UPDATE, async () => {
                    const input = parseBody(configUpdateSchema, ctx.request)
                    const data = await rpc.configUpdate(requireTenant(ctx.scope), {
                        ...input,
                        updatedBy: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, PaymentEndpoint.CONFIG_UPDATE)
                }),
        },
    ]
}
