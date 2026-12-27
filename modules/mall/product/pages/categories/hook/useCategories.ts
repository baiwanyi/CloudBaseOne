/**
 * 分类页面组合器：协调绑定弹窗上下文与查询/写入 Hook。
 * 复用约定：绑定弹窗当前分类由组合器持有，并同时驱动绑定查询与写入回调。
 * 关键约束：子 Hook 不互相导入，仅在组合器中组合返回并扩展协调字段。
 */
'use client'

import { useState } from 'react'
import { useCategoriesMutations } from './useCategoriesMutations'
import { useCategoriesQuery } from './useCategoriesQuery'
import type { ProductCategoryItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { UseCategoriesMutationsResult } from './useCategoriesMutations'
import type { UseCategoriesQueryResult } from './useCategoriesQuery'

export type UseCategoriesResult = UseCategoriesQueryResult &
    UseCategoriesMutationsResult & {
        bindingCategory: ProductCategoryItem | null
        openBindings: (item: ProductCategoryItem) => void
        closeBindings: () => void
    }

export const useCategories = (): UseCategoriesResult => {
    const [bindingCategory, setBindingCategory] = useState<ProductCategoryItem | null>(null)
    const query = useCategoriesQuery(bindingCategory?.id ?? null)
    const mutations = useCategoriesMutations()

    return {
        ...query,
        ...mutations,
        bindingCategory,
        openBindings: setBindingCategory,
        closeBindings: () => setBindingCategory(null),
    }
}
