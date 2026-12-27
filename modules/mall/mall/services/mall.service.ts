/**
 * 商城管理前端服务：封装运费模板与顾客地址管理端调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /product/mall 端点，响应已由 V4 包络解包。
 * 关键约束：请求不携带 tenantId；只传白名单字段，运费金额统一为整数分。
 */
import { requestWithTenant } from '@apps/utils'
import type {
    CustomerAddressDeleteInput,
    CustomerAddressDeleteResult,
    CustomerAddressItem,
    CustomerAddressListResult,
    CustomerAddressUpsertInput,
    MallFreightTemplateItem,
    MallFreightTemplateListResult,
    MallFreightTemplateUpsertInput,
} from '../../../../cloudfunctions/product/mall.contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/product', path, Object.fromEntries(Object.entries(body)))
}

export const mallAdminService = {
    listFreightTemplates: (): Promise<MallFreightTemplateListResult> => call('/mall/freight/list'),
    upsertFreightTemplate: (input: MallFreightTemplateUpsertInput): Promise<MallFreightTemplateItem> =>
        call('/mall/freight/upsert', input),
    listAddresses: (customerId: number): Promise<CustomerAddressListResult> =>
        call('/mall/address/list', { customerId }),
    upsertAddress: (input: CustomerAddressUpsertInput): Promise<CustomerAddressItem> =>
        call('/mall/address/upsert', input),
    deleteAddress: (input: CustomerAddressDeleteInput): Promise<CustomerAddressDeleteResult> =>
        call('/mall/address/delete', input),
}
