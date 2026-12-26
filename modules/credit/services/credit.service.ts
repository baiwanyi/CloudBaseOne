/**
 * 积分计费前端服务：封装余额、策略、功能单价目录与加量包目录的会话鉴权调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /credit 管理端点，响应已由 V4 包络解包。
 * 关键约束：请求不携带 tenantId；积分数量与单价由服务端计算，前端只做展示与策略配置。
 */
import { requestWithTenant } from '@apps/utils'
import type {
    CreditBalanceDto,
    CreditPackListResult,
    CreditPolicyDto,
    CreditPolicyUpsertInput,
    CreditPriceCatalogListResult,
} from '../credit.contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/credit', path, Object.fromEntries(Object.entries(body)))
}

export const creditService = {
    balance: (): Promise<CreditBalanceDto> => call('/admin/balance'),
    policy: (): Promise<CreditPolicyDto> => call('/admin/policy/get'),
    updatePolicy: (input: CreditPolicyUpsertInput): Promise<CreditPolicyDto> => call('/admin/policy/upsert', input),
    priceCatalog: (): Promise<CreditPriceCatalogListResult> => call('/admin/price-catalog/list'),
    packs: (): Promise<CreditPackListResult> => call('/admin/packs/list'),
}
