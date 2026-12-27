/**
 * 代理商商品范围查询 Hook：读取范围列表与分类/品牌选项。
 * 复用约定：数据经 agentService 获取，分类/品牌选项经契约端点只读访问商品模块。
 * 关键约束：空列表兜底为空数组，查询错误合并为页面级文案。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import type { AgentScopeItem } from '../../../../../../cloudfunctions/agent/agent.contracts'
import type { ProductCategoryItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { BrandOption } from '../../../services/agent.service'
import { agentService } from '../../../services/agent.service'

export interface UseAgentScopesQueryResult {
    scopes: AgentScopeItem[]
    categories: ProductCategoryItem[]
    brands: BrandOption[]
    agentId: number | null
    setAgentId: (agentId: number | null) => void
    isLoading: boolean
    error: string | null
}

export const useAgentScopesQuery = (): UseAgentScopesQueryResult => {
    const [agentId, setAgentId] = useState<number | null>(null)
    const scopesQuery = useQuery({
        queryKey: ['agent-scopes', 'list', agentId],
        queryFn: () => agentService.listAgentScopes(agentId),
    })
    const categoriesQuery = useQuery({
        queryKey: ['product-categories', 'list'],
        queryFn: () => agentService.listCategoryOptions(),
    })
    const brandsQuery = useQuery({
        queryKey: ['product-brands', 'active'],
        queryFn: () => agentService.listBrandOptions(),
    })
    const firstError = scopesQuery.error ?? categoriesQuery.error ?? brandsQuery.error
    return {
        scopes: scopesQuery.data ?? [],
        categories: categoriesQuery.data ?? [],
        brands: brandsQuery.data ?? [],
        agentId,
        setAgentId,
        isLoading: scopesQuery.isLoading,
        error: firstError instanceof Error ? firstError.message : null,
    }
}
