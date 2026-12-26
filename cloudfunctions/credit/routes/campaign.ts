/**
 * 积分活动与明细路由：活动列表/领取、流水、趋势、CSV 导出与平台账本只读接口。
 * 复用约定：入参经 zod 校验，数据经 CreditRpc；管理面用 credit:read/manage，内部领取走内部密钥。
 * 关键约束：领取按日幂等并由服务端重算积分发放，导出仅返回脱敏流水白名单。
 */
import {
    campaignClaimSchema,
    creditExportSchema,
    creditLedgerListSchema,
    creditTrendSchema,
    parseBody,
} from './fields'
import {
    CREDIT_PATHS,
    adminReadGuards,
    handleRoute,
    internalGuards,
    type CreditRoute,
} from './shared'
import type { CreditRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { CreditEndpoint } from '../../../modules/credit/credit.contracts'
import { okResult, type CreditPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createCampaignRoutes(rpc: CreditRpc): readonly CreditRoute[] {
    return [
        {
            method: 'POST',
            path: CREDIT_PATHS.adminCampaignList,
            guards: adminReadGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.ADMIN_CAMPAIGN_LIST, async () => {
                    const data = await rpc.campaignList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, CreditEndpoint.ADMIN_CAMPAIGN_LIST)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.adminCampaignClaim,
            guards: adminReadGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.ADMIN_CAMPAIGN_CLAIM, async () => {
                    const input = parseBody(campaignClaimSchema, ctx.request)
                    const data = await rpc.campaignClaim(
                        requireTenant(ctx.scope),
                        input.campaignCode,
                        input.customerId,
                    )
                    return okResult(ctx.scope, data, CreditEndpoint.ADMIN_CAMPAIGN_CLAIM)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.adminLedgerList,
            guards: adminReadGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.ADMIN_LEDGER_LIST, async () => {
                    const input = parseBody(creditLedgerListSchema, ctx.request)
                    const data = await rpc.ledgerList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CreditEndpoint.ADMIN_LEDGER_LIST)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.adminTrend,
            guards: adminReadGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.ADMIN_TREND, async () => {
                    const { days } = parseBody(creditTrendSchema, ctx.request)
                    const data = await rpc.trend(requireTenant(ctx.scope), days)
                    return okResult(ctx.scope, data, CreditEndpoint.ADMIN_TREND)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.adminExport,
            guards: adminReadGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.ADMIN_EXPORT, async () => {
                    const { limit } = parseBody(creditExportSchema, ctx.request)
                    const data = await rpc.exportLedger(requireTenant(ctx.scope), limit)
                    return okResult(ctx.scope, data, CreditEndpoint.ADMIN_EXPORT)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.adminLedgerPlatform,
            guards: adminReadGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.ADMIN_LEDGER_PLATFORM, async () => {
                    const data = await rpc.ledgerPlatform(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, CreditEndpoint.ADMIN_LEDGER_PLATFORM)
                }),
        },
        {
            method: 'POST',
            path: CREDIT_PATHS.internalCampaignClaim,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<CreditPayload>> =>
                handleRoute(ctx.scope, CreditEndpoint.INTERNAL_CAMPAIGN_CLAIM, async () => {
                    const input = parseBody(campaignClaimSchema, ctx.request)
                    const data = await rpc.campaignClaim(
                        requireTenant(ctx.scope),
                        input.campaignCode,
                        input.customerId,
                    )
                    return okResult(ctx.scope, data, CreditEndpoint.INTERNAL_CAMPAIGN_CLAIM)
                }),
        },
    ]
}
