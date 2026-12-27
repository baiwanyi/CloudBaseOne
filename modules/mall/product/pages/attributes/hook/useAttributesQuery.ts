/**
 * 属性查询 Hook：读取属性分组与属性定义（含预设值），并按选中分组过滤属性。
 * 复用约定：数据经 productService 获取，分组/属性数据按资源键缓存。
 * 关键约束：空列表兜底为空数组；筛选在客户端按 groupId 过滤，服务端一次返回完整列表。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import type { ProductAttributeGroupItem, ProductAttributeItem } from '../../../../../../cloudfunctions/product/product.contracts'
import { productService } from '../../../services/product.service'

export interface UseAttributesQueryResult {
    groups: ProductAttributeGroupItem[]
    attributes: ProductAttributeItem[]
    isLoading: boolean
    error: string | null
}

export const useAttributesQuery = (groupId: number | null): UseAttributesQueryResult => {
    const groupsQuery = useQuery({
        queryKey: ['product-attribute-groups', 'list'],
        queryFn: () => productService.listAttributeGroups(),
    })
    const attributesQuery = useQuery({
        queryKey: ['product-attributes', 'list', 'all'],
        queryFn: () => productService.listAttributes(),
    })

    const groups = useMemo(() => groupsQuery.data ?? [], [groupsQuery.data])
    const allAttributes = useMemo(() => attributesQuery.data ?? [], [attributesQuery.data])
    const attributes = useMemo(
        () => (groupId === null ? allAttributes : allAttributes.filter((item) => item.groupId === groupId)),
        [allAttributes, groupId],
    )
    const firstError = groupsQuery.error ?? attributesQuery.error

    return {
        groups,
        attributes,
        isLoading: groupsQuery.isLoading || attributesQuery.isLoading,
        error: firstError instanceof Error ? firstError.message : null,
    }
}
