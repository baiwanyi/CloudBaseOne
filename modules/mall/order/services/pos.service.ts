/**
 * 收银台服务端点：封装折扣权限配置、应付试算与超限二次授权。
 * 复用约定：经 @apps/utils 的 requestWithTenant 访问 /order/pos 端点，响应已由 V4 包络解包。
 * 关键约束：金额与折扣由服务端重算，前端仅提交使用意图；申请/授权身份由服务端会话推导。
 */
import { requestWithTenant } from '@apps/utils'
import type { PosCheckoutPreviewInput, PosCheckoutPreviewResult, PosDiscountPolicy } from '../../../../cloudfunctions/order/order.contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/order', path, Object.fromEntries(Object.entries(body)))
}

export const posService = {
    policies: (): Promise<{ items: PosDiscountPolicy[] }> => call('/pos/policy/list'),
    upsertPolicy: (input: Omit<PosDiscountPolicy, 'id'>): Promise<unknown> => call('/pos/policy/upsert', input),
    preview: (input: PosCheckoutPreviewInput): Promise<PosCheckoutPreviewResult> =>
        call('/pos/checkout/preview', input),
    requestAuthorization: (input: { orderNo: string; payload?: object }): Promise<unknown> =>
        call('/pos/authorization/request', input),
    decideAuthorization: (input: {
        orderNo: string
        approved: boolean
        authorizerRole: 'tenant_owner' | 'platform_admin'
    }): Promise<unknown> => call('/pos/authorization/decide', input),
}
