/**
 * 代理商体系服务层：封装代理商商品范围维护及跨模块商品/分类/品牌只读选项。
 * 复用约定：业务端点经 /agent 前缀调用，商品选项经契约端点只读调用 /product，不 import 其他模块内部文件。
 * 关键约束：所有写操作带租户标识并经会话 Cookie + CSRF；范围类型为 1=分类 2=品牌 3=编码商品。
 */
import { requestWithTenant } from '@apps/utils'
import type { AgentScopeItem, AgentScopeUpsertInput } from '../../../../cloudfunctions/agent/agent.contracts'
import type { ProductCategoryItem } from '../../../../cloudfunctions/product/product.contracts'
import { ProductEndpoint } from '../../../../cloudfunctions/product/product.contracts'

/** 品牌下拉选项（来自商品模块公开端点） */
export interface BrandOption {
    id: number
    name: string
    image: string | null
}

/** 写入端点通用返回：资源 ID */
export interface AgentIdResult {
    id: number
}

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/agent', path, Object.fromEntries(Object.entries(body)))
}

export const agentService = {
    listAgentScopes: async (agentId?: number | null): Promise<AgentScopeItem[]> => {
        const result = await call<{ items: AgentScopeItem[] }>('/scopes/list', {
            ...(agentId === undefined || agentId === null ? {} : { agentId }),
        })
        return result.items
    },
    upsertAgentScope: (input: AgentScopeUpsertInput): Promise<AgentIdResult> => call('/scopes/upsert', input),
    deleteAgentScope: (id: number): Promise<AgentIdResult> => call('/scopes/delete', { id }),
    listProductOptions: async (): Promise<Array<{ id: number; title: string; code: string | null }>> => {
        const result = await requestWithTenant<{ items: Array<{ id: number; title: string; code: string | null }> }>(
            '/product',
            ProductEndpoint.PRODUCTS_LIST,
            { page: 1, pageSize: 100 },
        )
        return result.items
    },
    listCategoryOptions: async (): Promise<ProductCategoryItem[]> => {
        const result = await requestWithTenant<{ items: ProductCategoryItem[] }>(
            '/product',
            ProductEndpoint.CATEGORIES_LIST,
            {},
        )
        return result.items
    },
    listBrandOptions: async (): Promise<BrandOption[]> => {
        const result = await requestWithTenant<{ items: BrandOption[] }>('/product', ProductEndpoint.BRANDS_ACTIVE, {})
        return result.items
    },
}
