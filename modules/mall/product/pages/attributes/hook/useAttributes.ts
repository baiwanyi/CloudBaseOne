/**
 * 属性页面组合器：协调选中分组状态与查询、写入 Hook。
 * 复用约定：选中分组由组合器持有并驱动属性过滤，子 Hook 各自封装读写与弹窗状态。
 * 关键约束：子 Hook 不互相导入，仅在组合器中组合返回并扩展协调字段。
 */
'use client'

import { useState } from 'react'
import { useAttributesMutations } from './useAttributesMutations'
import { useAttributesQuery } from './useAttributesQuery'
import type { ProductAttributeItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { UseAttributesMutationsResult } from './useAttributesMutations'
import type { UseAttributesQueryResult } from './useAttributesQuery'

export type UseAttributesResult = UseAttributesQueryResult &
    UseAttributesMutationsResult & {
        selectedGroupId: number | null
        setSelectedGroupId: (groupId: number | null) => void
        valueAttribute: ProductAttributeItem | null
    }

export const useAttributes = (): UseAttributesResult => {
    const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null)
    const query = useAttributesQuery(selectedGroupId)
    const mutations = useAttributesMutations()

    const valueAttribute =
        mutations.valueAttributeId === null
            ? null
            : (query.attributes.find((item) => item.id === mutations.valueAttributeId) ?? null)

    return { ...query, ...mutations, selectedGroupId, setSelectedGroupId, valueAttribute }
}
